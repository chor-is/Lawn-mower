// final-map.js (T2): crisp 2D top view of the final map, layers build up in the same order as the 3D case
// (PLAN p1-5-a, 10 s). Takes { map }: pass the reviewed map so it matches what the 3D scene shows.

import { fitBounds, map2d } from './draw2d.js';
import { seg } from '../core/anim.js';
import { getMap } from '../core/store.js';
import { mapBounds } from '../part1/p1-common.js';

export default function finalMap({ map } = {}) {
  const m = map || getMap();
  const b = mapBounds(m, 4);
  return {
    duration: 10,
    title: 'แผนที่สุดท้าย (มุมบน)',
    aspect: (b.xMax - b.xMin) / (b.zMax - b.zMin),
    posterAtEnd: true,
    draw(ctx, t, w, h) {
      const tf = fitBounds(b, w, h, 10);
      map2d(ctx, tf, m, {
        layers: ['lanes', 'field', 'grid', 'trees', 'rings', 'zones', 'anchors', 'checkpoint'],
        alpha: {
          field: seg(t, 0, 2),
          grid: seg(t, 0, 2),
          trees: seg(t, 2, 4),
          rings: seg(t, 4, 6),
          zones: seg(t, 6, 8),
          anchors: seg(t, 8, 10),
          checkpoint: seg(t, 8, 10),
          lanes: seg(t, 8, 10),
        },
      });
    },
  };
}
