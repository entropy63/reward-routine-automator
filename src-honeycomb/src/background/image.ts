// A random image for visual search, drawn locally with OffscreenCanvas, so the
// extension needs no image hosts at all.

export async function randomImage(): Promise<{ base64: string; mimeType: string }> {
  const w = 640
  const h = 480
  const canvas = new OffscreenCanvas(w, h)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas unavailable')
  const hue = Math.random() * 360
  const sky = ctx.createLinearGradient(0, 0, 0, h)
  sky.addColorStop(0, `hsl(${hue}, 60%, 70%)`)
  sky.addColorStop(1, `hsl(${(hue + 40) % 360}, 55%, 45%)`)
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, w, h)
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = `hsla(${(hue + Math.random() * 180) % 360}, 70%, ${30 + Math.random() * 50}%, ${0.4 + Math.random() * 0.5})`
    ctx.beginPath()
    if (Math.random() < 0.5) {
      ctx.arc(Math.random() * w, Math.random() * h, 20 + Math.random() * 120, 0, Math.PI * 2)
    } else {
      ctx.moveTo(Math.random() * w, Math.random() * h)
      for (let p = 0; p < 3; p++) ctx.lineTo(Math.random() * w, Math.random() * h)
      ctx.closePath()
    }
    ctx.fill()
  }
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 })
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return { base64: btoa(binary), mimeType: 'image/jpeg' }
}
