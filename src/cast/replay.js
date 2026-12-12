// replays an asciicast v2 file frame by frame: window.__trailerStep(t) writes every byte printed by cast time
// from + t * speed (a pause longer than idle cut to idle), and returns once xterm.js drew them, inline images included
// (the image addon reads the OSC 1337 a program prints). The query: from, speed, idle, trickle, bg, fg, cursor, pad
/* global Terminal, ImageAddon */
const q = new URLSearchParams(location.search)
const mark = (s) => document.querySelector('meta[name=shot-ready]').setAttribute('content', s)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const frame = () => new Promise((r) => requestAnimationFrame(() => r()))

let term
let events = []
let next = 0
const from = Number(q.get('from') ?? 0)
const speed = Number(q.get('speed') ?? 1)
const idle = Number(q.get('idle') ?? 1e9)

const write = (data) => new Promise((r) => term.write(data, r))
const IMAGE = /\u001b\]1337;File=[^\u0007]*\u0007/g
const hasImage = (d) => d.includes('\u001b]1337;')

/** writes the events due by cast time c. Only the last inline image of the batch is decoded: the ones it paints over
 *  never show on a frame, and decoding every one of a fast stretch can crash the page */
async function writeUntil(c) {
   const due = []
   while (next < events.length && events[next].t <= c) due.push(events[next++].data)
   const last = due.findLastIndex(hasImage)
   for (let i = 0; i < due.length; i++) await write(i < last && hasImage(due[i]) ? due[i].replace(IMAGE, '') : due[i])
   return last >= 0
}

window.__trailerStep = async (t) => {
   const images = await writeUntil(from + t * speed)
   await frame()
   if (images) {
      // the addon decodes an inline image off the write path
      await sleep(120)
      await frame()
   }
}

;(async () => {
   try {
      const lines = (await (await fetch('/cast')).text()).trim().split('\n')
      const head = JSON.parse(lines[0])
      let last = 0
      let shift = 0
      for (const l of lines.slice(1)) {
         const [at, kind, data] = JSON.parse(l)
         if (kind !== 'o') continue
         const gap = at - last
         if (gap > idle) shift += gap - idle
         last = at
         events.push({ t: at - shift, data })
      }
      // trickle=<lines a second>: a burst printed at once (a long listing) spread line by line from its time, as a slow
      // terminal prints it, so the eye sees it scroll
      const trickle = Number(q.get('trickle') ?? 0)
      if (trickle > 0) {
         const spread = []
         for (const e of events) {
            const parts = e.data.split(/(?<=\n)/)
            if (parts.length < 4) spread.push(e)
            else parts.forEach((data, i) => spread.push({ t: e.t + i / trickle, data }))
         }
         events = spread
         let at = 0
         for (const e of events) at = e.t = Math.max(e.t, at)
      }
      // one event a whole inline image: the recorder cut an image escape over many reads of the pty
      const whole = []
      let open = null
      for (const e of events) {
         if (open) {
            open.data += e.data
            if (open.data.lastIndexOf('\u0007') > open.data.lastIndexOf('\u001b]1337;')) open = null
            continue
         }
         whole.push(e)
         if (e.data.lastIndexOf('\u001b]1337;') > e.data.lastIndexOf('\u0007')) open = e
      }
      events = whole
      const bg = q.get('bg') ?? '#0d1626'
      const fg = q.get('fg') ?? '#c9d6ee'
      document.body.style.background = bg
      await document.fonts.load("16px 'cast'")
      await document.fonts.load("bold 16px 'cast'")
      // the terminal fills the page but its padding, its cells as big as both sides allow
      const pad = Math.round(innerHeight * Number(q.get('pad') ?? 0.04))
      const box = { width: innerWidth - 2 * pad, height: innerHeight - 2 * pad }
      const el = document.getElementById('term')
      Object.assign(el.style, { left: `${pad}px`, top: `${pad}px`, width: `${box.width}px`, height: `${box.height}px` })
      const fontSize = Math.floor(Math.min(box.width / (head.width * 0.602), box.height / (head.height * 1.18)) * 10) / 10
      term = new Terminal({
         cols: head.width,
         rows: head.height,
         fontFamily: "'cast', monospace",
         fontSize,
         lineHeight: 1.12,
         cursorBlink: false,
         allowProposedApi: true,
         scrollback: 0,
         theme: { background: bg, foreground: fg, cursor: q.get('cursor') ?? fg, brightBlack: q.get('dim') ?? '#5b6b88' },
      })
      term.loadAddon(new ImageAddon.ImageAddon({ iipSupport: true, sixelSupport: false }))
      term.open(el)
      // the estimate can overflow the box: smaller until the drawn screen fits
      const screen = document.querySelector('#term .xterm-screen')
      for (let i = 0; i < 20; i++) {
         const r = screen.getBoundingClientRect()
         if (r.height <= box.height && r.width <= box.width) break
         term.options.fontSize = Math.round((term.options.fontSize - 0.3) * 10) / 10
         await frame()
      }
      // centred in the page
      const r = screen.getBoundingClientRect()
      el.style.left = `${Math.round((innerWidth - r.width) / 2)}px`
      el.style.top = `${Math.round((innerHeight - r.height) / 2)}px`
      // the cast's state at `from`, written before the first frame
      await writeUntil(from)
      await frame()
      mark('ready')
   } catch (e) {
      // the filmer reads it and fails the take, never films the error
      window.__fault = String(e?.stack ?? e)
      mark('ready')
   }
})()
