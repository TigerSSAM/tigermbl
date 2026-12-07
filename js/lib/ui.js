import { h } from './dom.js';
import { SENSORS, PERMISSIONS } from '../data/experiments.js';

export function badges(list) {
  return h('div', { class: 'badges' },
    list.map((s) => h('span', { class: 'badge', 'data-s': s }, SENSORS[s] || s)));
}

export function permissionNames(list) {
  return list.map((p) => PERMISSIONS[p] || p).join(', ');
}
