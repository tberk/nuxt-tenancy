/** One hill as an SVG path. It repeats every 1440 units, so a 2880-wide hill loops by moving half its width. */
export function hillPath(seed: number, base: number, amplitude: number, width = 2880, height = 560) {
  const points: string[] = []
  for (let x = 0; x <= width; x += 24) {
    const t = 2 * Math.PI * x / 1440
    const y = base - amplitude * (0.72 * Math.sin(t * 2 + seed) + 0.28 * Math.sin(t * 3 + seed * 2.3))
    points.push(`${x} ${y.toFixed(1)}`)
  }
  return `M0 ${height}L${points.join(' ')}L${width} ${height}Z`
}

/** A peak standing on `ground`, with a rounded top: its outline and its shaded side. */
export function peakPaths(x: number, ground: number, height: number, halfWidth: number) {
  const top = ground - height
  const point = (dx: number, dy: number) => `${+(x + halfWidth * dx).toFixed(1)} ${+(top + height * dy).toFixed(1)}`
  const left = `${x - halfWidth} ${ground}`
  const right = `${x + halfWidth} ${ground}`
  return {
    outline: `M${left}L${point(-0.06, 0.06)}Q${point(0, 0)} ${point(0.06, 0.06)}L${right}Z`,
    shade: `M${point(0, 0.03)}L${point(0.1, 0.26)}L${point(-0.03, 0.42)}L${point(0.2, 0.66)}L${point(0.12, 1)}L${right}L${point(0.06, 0.06)}Q${point(0.02, 0.03)} ${point(0, 0.03)}Z`,
  }
}
