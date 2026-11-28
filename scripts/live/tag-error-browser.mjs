import { chromium } from 'playwright'

const base = process.env.HUNT_WEB_URL || 'http://127.0.0.1:8099'
const results = []
const farMessage = 'You are too far apart for GPS to corroborate that tag'

function record(name, pass, evidence) {
  results.push({ name, pass })
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${evidence}`)
}

function geoScript(lat, lng) {
  return `(() => {
    const position = () => ({
      coords: { latitude: ${lat}, longitude: ${lng}, accuracy: 8, altitude: null, altitudeAccuracy: null, heading: null, speed: null },
      timestamp: Date.now(),
    })
    navigator.geolocation.getCurrentPosition = (success) => { success(position()) }
    navigator.geolocation.watchPosition = (success) => {
      success(position())
      return setInterval(() => success(position()), 1000)
    }
  })()`
}

async function openRoute(page, path, fallbackButton) {
  const response = await page.goto(`${base}${path}`, { waitUntil: 'domcontentloaded' })
  const missing = response?.status() === 404 || (await page.getByText(/this page doesn.t exist/i).isVisible().catch(() => false))
  if (!missing) return
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: fallbackButton }).click()
}

async function clickNamed(page, name) {
  await page.getByRole('button', { name, exact: true }).click()
}

const browser = await chromium.launch({ headless: true })
const hunter = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ['geolocation'], geolocation: { latitude: 41.88262, longitude: -87.6233 } })
const runner = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ['geolocation'], geolocation: { latitude: 41.88264, longitude: -87.6233 } })
await hunter.addInitScript(geoScript(41.88262, -87.6233))
await runner.addInitScript(geoScript(41.88264, -87.6233))
const hostPage = await hunter.newPage()
const runnerPage = await runner.newPage()
hostPage.setDefaultTimeout(25000)
runnerPage.setDefaultTimeout(25000)
const calls = []
await hostPage.route('**/rpc/request_tag', async (route) => {
  calls.push(Date.now())
  await route.fulfill({
    status: 400,
    contentType: 'application/json',
    body: JSON.stringify({ code: 'P0001', message: farMessage, details: null, hint: null }),
  })
})

try {
  await openRoute(hostPage, '/create', 'Host a game')
  await hostPage.getByText('Create a game').waitFor()
  await hostPage.getByRole('textbox', { name: /your name in the lobby/i }).fill('HostErr')
  await clickNamed(hostPage, 'Hunter')
  for (let index = 0; index < 4; index += 1) await hostPage.getByRole('button', { name: 'Decrease Hunters' }).click()
  for (let index = 0; index < 4; index += 1) await hostPage.getByRole('button', { name: 'Decrease Head start' }).click()
  await hostPage.getByRole('checkbox', { name: /safety rules/i }).click()
  await hostPage.getByRole('checkbox', { name: /live tracking/i }).click()
  await hostPage.getByRole('button', { name: 'Create match' }).click()
  await hostPage.getByRole('button', { name: 'Start match' }).waitFor()
  const code = (await hostPage.locator('text=/^[A-Z0-9]{6}$/').allTextContents()).map((value) => value.trim()).find((value) => value !== 'ONLINE')
  if (!code) throw new Error('room code was not visible')

  await openRoute(runnerPage, `/join?code=${code}`, 'Join a game')
  const codeBox = runnerPage.getByRole('textbox', { name: 'Room code' })
  await codeBox.waitFor()
  if ((await codeBox.inputValue()) !== code) await codeBox.fill(code)
  await runnerPage.getByRole('textbox', { name: /your name in the lobby/i }).fill('RunErr')
  await runnerPage.getByRole('checkbox', { name: /safety rules/i }).click()
  await runnerPage.getByRole('checkbox', { name: /live tracking/i }).click()
  const join = runnerPage.getByRole('button', { name: 'Join match' })
  await join.scrollIntoViewIfNeeded()
  await join.click()
  await runnerPage.getByText(/waiting for the host/i).waitFor({ timeout: 20000 })
  await clickNamed(hostPage, 'Start match')
  await hostPage.getByRole('button', { name: 'Tag player' }).waitFor({ timeout: 30000 })
  await clickNamed(hostPage, 'Tag player')
  const target = hostPage.getByRole('button', { name: /RunErr/ })
  await target.waitFor({ timeout: 20000 })
  await hostPage.evaluate(() => {
    crypto.randomUUID = () => {
      throw new Error('uuid blocked')
    }
  })
  await target.click()
  await hostPage.waitForTimeout(1500)
  record('tag request still sends when randomUUID throws', calls.length > 0, `requests=${calls.length}`)
  const title = await hostPage.getByText('Tag a runner', { exact: true }).boundingBox()
  const error = hostPage.getByText(farMessage)
  const boxes = []
  for (let index = 0; index < (await error.count()); index += 1) boxes.push(await error.nth(index).boundingBox())
  const inSheet = Boolean(title && boxes.some((box) => box && box.y >= title.y - 4))
  const described = boxes.map((box) => (box ? `y=${Math.round(box.y)} h=${Math.round(box.height)}` : 'null')).join(', ') || 'none'
  record('failed tag request is visible inside the sheet', calls.length > 0 && inSheet, `title y=${title ? Math.round(title.y) : 'none'} errors=${described}`)
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  record('error visibility flow', false, message.split('\n').find((line) => line.trim().startsWith('waiting for')) ?? message.split('\n')[0])
} finally {
  const close = hostPage.getByRole('button', { name: 'Close' })
  if (await close.isVisible().catch(() => false)) await close.click().catch(() => undefined)
  const leave = hostPage.getByRole('button', { name: 'Leave', exact: true })
  if (await leave.isVisible().catch(() => false)) await leave.click().catch(() => undefined)
  const end = hostPage.getByRole('button', { name: 'End game' })
  if (await end.isVisible().catch(() => false)) await end.click().catch(() => undefined)
  const endLobby = hostPage.getByRole('button', { name: 'End lobby' })
  if (await endLobby.isVisible().catch(() => false)) await endLobby.click().catch(() => undefined)
  await browser.close()
}

const failed = results.filter((item) => !item.pass).length
console.log(`SUMMARY  ${results.length - failed} pass, ${failed} fail`)
process.exit(failed ? 1 : 0)
