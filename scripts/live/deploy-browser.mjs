import { chromium, webkit } from 'playwright'

const base = process.env.HUNT_WEB_URL || 'https://fvumanhunt.vercel.app'
const results = []

function record(name, pass, evidence) {
  results.push({ name, pass })
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${evidence}`)
}

function geoScript(lat, lng) {
  return `(() => {
    const position = () => ({
      coords: { latitude: ${lat}, longitude: ${lng}, accuracy: 5, altitude: null, altitudeAccuracy: null, heading: null, speed: null },
      timestamp: Date.now(),
    })
    navigator.geolocation.getCurrentPosition = (success) => { success(position()) }
    navigator.geolocation.watchPosition = (success) => {
      success(position())
      return setInterval(() => success(position()), 1000)
    }
  })()`
}

async function boot(browserType) {
  const browser = await browserType.launch({ headless: true })
  const hunter = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ['geolocation'], geolocation: { latitude: 41.88262, longitude: -87.6233 } })
  const runner = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ['geolocation'], geolocation: { latitude: 41.88264, longitude: -87.6233 } })
  await hunter.addInitScript(geoScript(41.88262, -87.6233))
  await runner.addInitScript(geoScript(41.88264, -87.6233))
  const hostPage = await hunter.newPage()
  const runnerPage = await runner.newPage()
  hostPage.setDefaultTimeout(25000)
  runnerPage.setDefaultTimeout(25000)
  return { browser, hostPage, runnerPage }
}

async function openRoute(page, path, fallbackButton) {
  const response = await page.goto(`${base}${path}`, { waitUntil: 'domcontentloaded' })
  const missing = response?.status() === 404 || (await page.getByText(/this page doesn.t exist/i).isVisible().catch(() => false))
  if (!missing) return true
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: fallbackButton }).click()
  return false
}

async function clickIfVisible(page, name) {
  const box = page.getByRole('checkbox', { name })
  if (await box.isVisible().catch(() => false)) {
    await box.click()
    return true
  }
  return false
}

async function exercise(browserType, label) {
  const session = await boot(browserType)
  try {
    const directCreate = await openRoute(session.hostPage, '/create', 'Host a game')
    record(`${label} direct /create URL`, directCreate, directCreate ? 'rendered' : '404')
    await session.hostPage.getByText('Create a game').waitFor()
    await session.hostPage.getByRole('textbox', { name: /your name in the lobby/i }).fill(`Host${label}`)
    const hunterRole = session.hostPage.getByRole('button', { name: 'Hunter', exact: true })
    if (await hunterRole.isVisible().catch(() => false)) await hunterRole.click()
    for (let index = 0; index < 4; index += 1) {
      const fewer = session.hostPage.getByRole('button', { name: 'Decrease Hunters' })
      if (await fewer.isVisible().catch(() => false)) await fewer.click()
    }
    for (let index = 0; index < 4; index += 1) {
      const shorter = session.hostPage.getByRole('button', { name: 'Decrease Head start' })
      if (await shorter.isVisible().catch(() => false)) await shorter.click()
    }
    await clickIfVisible(session.hostPage, /safety rules/i)
    const tracking = await clickIfVisible(session.hostPage, /live tracking/i)
    record(`${label} tracking consent is on the create screen`, tracking, tracking ? 'checkbox' : 'not in this deploy')
    await session.hostPage.getByRole('button', { name: 'Create match' }).click()
    await session.hostPage.getByRole('button', { name: 'Start match' }).waitFor()
    const codes = (await session.hostPage.locator('text=/^[A-Z0-9]{6}$/').allTextContents()).map((value) => value.trim())
    const code = codes.find((value) => value !== 'ONLINE')
    if (!code) throw new Error('room code was not visible')
    record(`${label} room created`, true, code)

    const directJoin = await openRoute(session.runnerPage, `/join?code=${code}`, 'Join a game')
    record(`${label} direct invitation URL`, directJoin, directJoin ? 'rendered' : '404')
    const codeBox = session.runnerPage.getByRole('textbox', { name: 'Room code' })
    await codeBox.waitFor()
    if ((await codeBox.inputValue()) !== code) await codeBox.fill(code)
    await session.runnerPage.getByRole('textbox', { name: /your name in the lobby/i }).fill(`Run${label}`)
    await clickIfVisible(session.runnerPage, /safety rules/i)
    await clickIfVisible(session.runnerPage, /live tracking/i)
    const join = session.runnerPage.getByRole('button', { name: 'Join match' })
    await join.scrollIntoViewIfNeeded()
    await join.click()
    await session.runnerPage.getByText(/waiting for the host/i).waitFor({ timeout: 20000 })
    record(`${label} runner joined the lobby`, true, code)

    await session.hostPage.waitForTimeout(12000)
    const start = session.hostPage.getByRole('button', { name: 'Start match' })
    await start.click()
    const gpsError = session.hostPage.getByText(/fresh GPS/i)
    if (await gpsError.isVisible().catch(() => false)) {
      record(`${label} server rejected a start before GPS was ready`, true, 'fresh GPS')
      await session.hostPage.waitForTimeout(8000)
      await start.click()
    }
    const tag = session.hostPage.getByRole('button', { name: /tag( player)?/i })
    await tag.waitFor({ timeout: 30000 })
    record(`${label} hunt started and the tag control is visible`, true, (await tag.innerText()).replace(/\s+/g, ' '))

    const pocket = session.hostPage.getByRole('button', { name: 'Pocket' })
    if (await pocket.isVisible().catch(() => false)) {
      await pocket.click()
      const pocketText = session.hostPage.getByText(/^(SAFE|NEARBY|DANGER|CRITICAL|WARNING|NEAR|NO FIX)/).first()
      await pocketText.waitFor({ timeout: 10000 })
      record(`${label} pocket mode shows a status`, true, (await pocketText.innerText()).replace(/\s+/g, ' '))
      const back = session.hostPage.getByRole('button', { name: 'Return to map' })
      if (await back.isVisible().catch(() => false)) await back.click()
    } else record(`${label} pocket mode shows a status`, false, 'Pocket button missing')

    await session.hostPage.getByRole('button', { name: /tag( player)?/i }).click()
    const target = session.hostPage.getByRole('button', { name: new RegExp(`Run${label}`) })
    await target.waitFor({ timeout: 20000 })
    record(`${label} runner is in the tag sheet`, true, (await target.innerText()).replace(/\s+/g, ' '))
    await target.click()
    await session.runnerPage.getByRole('button', { name: 'Confirm tag' }).waitFor({ timeout: 25000 })
    record(`${label} confirmation sheet arrived`, true, 'Confirm tag')
    await session.runnerPage.getByRole('button', { name: 'Confirm tag' }).click()
    const infected = session.runnerPage.getByText(/you've been infected/i)
    const infectedSeen = await infected.waitFor({ timeout: 4000 }).then(() => true).catch(() => false)
    record(`${label} infection transition`, infectedSeen, infectedSeen ? 'YOU HAVE BEEN INFECTED' : 'not shown by this deploy')
    const victory = session.runnerPage.getByText(/hunters win/i)
    await victory.waitFor({ timeout: 20000 })
    record(`${label} victory screen`, true, (await victory.innerText()).replace(/\s+/g, ' '))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    record(`${label} browser flow`, false, message.split('\n')[0])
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
