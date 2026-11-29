import { clean } from './clean-csl.js';
import { format, parse, parseMixed, parseNew, parseOld } from './ris.js';
import { upgradeCsl } from './upgrade-csl.js';

// Record tags from the upstream plugin's new and old format declarations.
const oldTags = 'A1 AV BT CP ED EP ID J1 JA JF JO L2 L3 N2 T1 U1 U2 U3 U4 U5 U6 Y1'.split(' ');
const newTags = 'A4 AD AN C1 C2 C3 C4 C5 C6 C7 C8 CA CN DA DB DO DP ET LA LB NV OP PY RI RN SE ST SV TA TT'.split(' ');

export function write(records) {
  return format(clean(upgradeCsl(records)));
}

export function readback(text) {
  return parse(text).map((record) => {
    const hasOld = oldTags.some((tag) => Object.hasOwn(record, tag));
    const hasNew = newTags.some((tag) => Object.hasOwn(record, tag));
    const read = hasOld === hasNew ? parseMixed : hasOld ? parseOld : parseNew;
    return upgradeCsl(read(record));
  });
}
