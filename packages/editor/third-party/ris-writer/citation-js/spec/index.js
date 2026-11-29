import TYPES from './types.json' with { type: 'json' }

import new_ from './new.json' with { type: 'json' }
import old from './old.js'
import mixed from './mixed.js'

export const SPECS = { new: new_, old, mixed }
export { TYPES }
