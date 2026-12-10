export interface MapMarker {
  x: number
  z: number
  color: string
  player?: boolean
  angle?: number
}
export class Minimap {
  private ctx: CanvasRenderingContext2D
  private route = new Path2D()
  private scale = 1
  private dx = 0
  private dz = 0
  private start = [0, 0]
  private startAngle = 0
  constructor(
    private canvas: HTMLCanvasElement,
    points: [number, number][],
  ) {
    canvas.width = 260
    canvas.height = 190
    this.ctx = canvas.getContext('2d')!
    if (!points.length) return
    const xs = points.map((p) => p[0]),
      zs = points.map((p) => p[1]),
      xmin = Math.min(...xs),
      zmin = Math.min(...zs),
      w = Math.max(...xs) - xmin,
      h = Math.max(...zs) - zmin
    this.scale = Math.min(220 / (w || 1), 150 / (h || 1))
    this.dx = (260 - w * this.scale) / 2 - xmin * this.scale
    this.dz = (190 - h * this.scale) / 2 - zmin * this.scale
    points.forEach(([x, z], i) => {
      const xx = x * this.scale + this.dx,
        zz = z * this.scale + this.dz
      if (!i) {
        this.route.moveTo(xx, zz)
        this.start = [xx, zz]
      } else this.route.lineTo(xx, zz)
    })
    this.route.closePath()
    if (points[1])
      this.startAngle = Math.atan2(
        points[1][1] - points[0][1],
        points[1][0] - points[0][0],
      )
  }
  draw(markers: MapMarker[]) {
    const c = this.ctx
    c.clearRect(0, 0, this.canvas.width, this.canvas.height)
    c.lineJoin = 'round'
    c.strokeStyle = '#3f4846'
    c.lineWidth = 8
    c.stroke(this.route)
    c.strokeStyle = '#cad2ce'
    c.lineWidth = 2
    c.stroke(this.route)
    c.save()
    c.translate(this.start[0], this.start[1])
    c.rotate(this.startAngle)
    c.fillStyle = '#fff'
    c.fillRect(-2, -7, 4, 14)
    c.restore()
    for (const m of markers) {
      c.save()
      c.translate(m.x * this.scale + this.dx, m.z * this.scale + this.dz)
      c.fillStyle = m.color
      c.strokeStyle = '#0d110d'
      c.lineWidth = 2
      c.beginPath()
      if (m.player) {
        c.rotate(-(m.angle ?? 0))
        c.moveTo(0, -8)
        c.lineTo(6, 6)
        c.lineTo(0, 3)
        c.lineTo(-6, 6)
        c.closePath()
      } else c.arc(0, 0, 4.5, 0, Math.PI * 2)
      c.fill()
      c.stroke()
      c.restore()
    }
  }
}
