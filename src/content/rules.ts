export const SAFETY_RULES = [
  'Stay inside the agreed boundary. Roads, vehicles, water, cliffs, and private property are out.',
  'Tag with light, consensual contact only. No tackling, grabbing, or shoving.',
  'Anyone can pause the game. Stop moving and wait when it is paused.',
  'Keep your phone unlocked with this screen open on the web. A locked browser cannot track location reliably.',
  'Do not trespass. If someone tells you to leave, pause and walk out.',
  'Unreliable GPS is a warning, never an automatic penalty.',
]

export const HOW_TO_PLAY = [
  {
    title: 'Classic',
    body: 'Runners get a head start. Hunters tag them by hand. Tagged runners go to jail. A free runner inside the jail can hold Jailbreak to release them. Hunters win if every runner is jailed. Runners win if one is still free when time runs out.',
  },
  {
    title: 'Infection',
    body: 'A tagged runner becomes a hunter immediately. There is no jail. Hunters win if everyone is infected. Runners win if someone is still human at the end.',
  },
  {
    title: 'Location',
    body: 'Hunters never see a live dot for a runner. Every ping, the server saves one approximate circle and shows that same circle to every hunter. Runners only get a distance band: safe, near, warning, or danger.',
  },
  {
    title: 'Tags',
    body: 'GPS cannot prove a tag. The hunter asks, and the runner confirms. A dispute goes to the host or referee. Do not spam the button.',
  },
]
