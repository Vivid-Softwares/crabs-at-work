// How a picture moves by itself: from one step straight to the next, round and round. Between two
// steps the app has nothing to do for it. Motion that glides would have it repainted at every
// refresh of the screen, and a redraw for every step took more than all the rest of the mod.

/** Every picture is back where it began after this long: a round of any of them goes into it whole. */
export const ROUND_MS = 2000

const round = (values: readonly (number | string)[], stepMs: number): string =>
  `values="${values.join(';')}" calcMode="discrete" begin="0s" dur="${(values.length * stepMs) / 1000}s" repeatCount="indefinite"/>`

/** Goes inside the shape whose `attribute` takes these values by turns, each for `stepMs`. */
export const turns = (attribute: 'opacity', values: readonly number[], stepMs: number): string => `<animate attributeName="${attribute}" ${round(values, stepMs)}`

/** The same for where it stands: `x,y`, or an angle and the point it turns about. */
export const moved = (type: 'translate' | 'rotate', values: readonly string[], stepMs: number): string =>
  `<animateTransform attributeName="transform" type="${type}" ${round(values, stepMs)}`

/**
 * The picture as it stands at `now`, on one beat with all others: their steps then fall together, and
 * the screen is drawn once for all. It also makes this source unlike any before it.
 */
export const onBeat = (source: string, now: number): string =>
  source.replace('<svg ', `<svg id="m${now}" `).replaceAll('begin="0s"', `begin="-${(now % ROUND_MS) / 1000}s"`)
