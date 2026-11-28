import { chromium, webkit } from 'playwright'

const base = process.env.HUNT_WEB_URL || 'http://127.0.0.1:8099'
const results = []

function record(name, pass, evidence) {
  results.push({ name, pass })
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${evidence}`)
}

function geoScript(lat, lng) {
  return `(() => {
    const position = () => ({
      coords: {
        latitude: ${lat},
        longitude: ${lng},
        accuracy: 8,
        altitude: null,
        altitudeAccuracy: null,
        heading: null,
        speed: null,
      },
      timestamp: Date.now(),
    })
    const watch = (success) => {
      success(position())
      const id = setInterval(() => success(position()), 1000)
      return id
    }
    navigator.geolocation.getCurrentPosition = (success) => { success(position()) }
    navigator.geolocation.watchPosition = (success) => watch(success)
  })()`
}

async function boot(browserType, label) {
  const browser = await browserType.launch({ headless: true })
  const hunter = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ['geolocation'], geolocation: { latitude: 41.88262, longitude: -87.6233 } })
  const runner = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ['geolocation'], geolocation: { latitude: 41.88264, longitude: -87.6233 } })
  await hunter.addInitScript(geoScript(41.88262, -87.6233))
  await runner.addInitScript(geoScript(41.88264, -87.6233))
  const hostPage = await hunter.newPage()
  const runnerPage = await runner.newPage()
  hostPage.setDefaultTimeout(25000)
  runnerPage.setDefaultTimeout(25000)
  return { browser, hostPage, runnerPage, label }
}

async function clickNamed(page, name) {
  await page.getByRole('button', { name, exact: true }).click()
}

async function openRoute(page, path, fallbackButton) {
  const response = await page.goto(`${base}${path}`, { waitUntil: 'domcontentloaded' })
  const missing =
    response?.status() === 404 ||
    (await page.getByText(/this page doesn.t exist/i).isVisible().catch(() => false))
  if (!missing) return true
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: fallbackButton }).click()
  return false
}

async function exercise(browserType, label) {
  const session = await boot(browserType, label)
  try {
    const directCreate = await openRoute(session.hostPage, '/create', 'Host a game')
    record(`${label} direct /create URL`, directCreate, directCreate ? 'the route rendered' : '404, opened Host a game from home')
    await session.hostPage.getByText('Create a game').waitFor()
    await session.hostPage.getByRole('textbox', { name: /your name in the lobby/i }).fill(`Host${label}`)
    await clickNamed(session.hostPage, 'Hunter')
    for (let index = 0; index < 4; index += 1) await session.hostPage.getByRole('button', { name: 'Decrease Hunters' }).click()
    for (let index = 0; index < 4; index += 1) await session.hostPage.getByRole('button', { name: 'Decrease Head start' }).click()
    await session.hostPage.getByRole('checkbox', { name: /safety rules/i }).click()
    await session.hostPage.getByRole('checkbox', { name: /live tracking/i }).click()
    await session.hostPage.getByRole('button', { name: 'Create match' }).click()
    await session.hostPage.getByRole('button', { name: 'Start match' }).waitFor()
    const codes = (await session.hostPage.locator('text=/^[A-Z0-9]{6}$/').allTextContents()).map((value) => value.trim())
    const code = codes.find((value) => value !== 'ONLINE')
    if (!code || code.length !== 6) throw new Error('room code was not visible')
    record(`${label} room created in the mobile UI`, true, code)

    const directJoin = await openRoute(session.runnerPage, `/join?code=${code}`, 'Join a game')
    record(`${label} direct /join URL`, directJoin, directJoin ? 'the route rendered' : '404, opened Join a game from home')
    await session.runnerPage.getByRole('textbox', { name: 'Room code' }).waitFor()
    if (!directJoin) await session.runnerPage.getByRole('textbox', { name: 'Room code' }).fill(code)
    const codeValue = await session.runnerPage.getByRole('textbox', { name: 'Room code' }).inputValue()
    record(
      directJoin ? `${label} invitation code is prefilled` : `${label} room code entered from the home join screen`,
      codeValue === code,
      codeValue,
    )
    await session.runnerPage.getByRole('textbox', { name: /your name in the lobby/i }).fill(`Run${label}`)
    await session.runnerPage.getByRole('checkbox', { name: /safety rules/i }).click()
    await session.runnerPage.getByRole('checkbox', { name: /live tracking/i }).click()
    const join = session.runnerPage.getByRole('button', { name: 'Join match' })
    await join.scrollIntoViewIfNeeded()
    if (await join.isDisabled()) throw new Error('Join match stayed disabled')
    await join.click()
    await session.runnerPage.getByText(/waiting for the host|could not join|no game|sign in/i).waitFor({ timeout: 20000 })
    const joinedText = await session.runnerPage.locator('body').innerText()
    if (!/waiting for the host/i.test(joinedText)) throw new Error(joinedText.replace(/\s+/g, ' ').slice(-400))

    await clickNamed(session.hostPage, 'Start match')
    await session.hostPage.getByRole('button', { name: 'Tag player' }).waitFor({ timeout: 30000 })
    record(`${label} hunter Tag button is visible`, true, 'Tag player')
    await clickNamed(session.hostPage, 'Tag player')
    const target = session.hostPage.getByRole('button', { name: new RegExp(`Run${label}`) })
    await target.waitFor({ timeout: 20000 })
    record(`${label} nearby runner is in the tag sheet`, true, await target.innerText())
    await target.click()
    await session.runnerPage.getByRole('button', { name: 'Confirm tag' }).waitFor({ timeout: 20000 })
    record(`${label} runner confirmation sheet arrived without a manual reload`, true, 'Confirm tag')
    await session.runnerPage.getByRole('button', { name: 'Confirm tag' }).click()
    const outcome = session.runnerPage.getByText(/you are jailed|hunters win/i)
    await outcome.waitFor({ timeout: 20000 })
    record(`${label} confirming the tag captures the runner in the UI`, true, (await outcome.innerText()).replace(/\s+/g, ' '))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const detail = message.split('\n').map((line) => line.trim()).find((line) => line.startsWith('waiting for') || line.includes('Error:')) ?? message.split('\n')[0]
    record(`${label} browser tag flow`, false, detail)
  } finally {
    const end = session.hostPage.getByRole('button', { name: 'End lobby' })
    if (await end.isVisible().catch(() => false)) await end.click().catch(() => undefined)
    await session.browser.close()
  }
}

if (process.env.ONLY !== 'Safari') await exercise(chromium, 'Chrome')
if (process.env.ONLY !== 'Chrome') await exercise(webkit, 'Safari')
const failed = results.filter((item) => !item.pass).length
console.log(`SUMMARY  ${results.length - failed} pass, ${failed} fail`)
process.exit(failed ? 1 : 0)
