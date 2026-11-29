import NEW from './new.json' with { type: 'json' }
import ADDITIONS from './additions.json' with { type: 'json' }

export default NEW.concat(ADDITIONS)
