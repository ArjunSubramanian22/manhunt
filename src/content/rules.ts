export const SAFETY_RULES = [
  'Stay inside the agreed boundary. Roads, vehicles, water, cliffs, and private property are out.',
  'Tag with light, consensual contact only. No tackling, grabbing, or shoving.',
  'Anyone can pause the game. Stop moving and wait when it is paused.',
  'Keep your phone unlocked with this screen open on the web. A locked browser cannot track location reliably.',
  'Do not trespass. If someone tells you to leave, pause and walk out.',
  'Unreliable GPS is a warning, never an automatic penalty.',
]

export const TRACKING_CONSENT =
  'I understand the tracking. After the head start, hunters see the live location of every runner and fellow hunter. Runners see other runners only. Runners never receive hunter coordinates, directions, or trails. They get a distance warning: Safe, Nearby, Danger, or Critical.'

export const HOW_TO_PLAY = [
  {
    title: 'Infection',
    body: 'A confirmed tag turns that runner into a hunter immediately. The match continues. Hunters win when no runners remain. Runners win if one is still human when time runs out.',
  },
  {
    title: 'Location',
    body: 'Hunters see live runner and hunter dots during the hunt. During the head start they do not see runners. Runners see fellow runners and a distance band only: Safe over 80 meters, Nearby within 80, Danger within 50, Critical within 25. No hunter direction is ever shown.',
  },
  {
    title: 'Tags',
    body: 'GPS cannot prove a tag. The hunter asks, and the runner confirms the physical touch. A dispute goes to the host or referee. A confirmed tag never happens from GPS alone.',
  },
]
