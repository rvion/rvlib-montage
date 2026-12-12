// the identity of rvlib-montage: a clapper whose board holds lines of text (icon.svg beside this file), on teal.
// `sk assets identity` renders public/ (favicon, logo, og) from it; the hub's tile reads icon.svg
import { svg, type Brand } from 'rvlib-shipkit'

const brand: Brand = {
    name: 'rvlib-montage',
    tagline: 'a video from a text file',
    palette: { bg: '#0b2423', accent: '#2ec4bf', ink: '#f2fbfa' },
    mark: svg(new URL('./icon.svg', import.meta.url)),
    icon: svg(new URL('./icon.svg', import.meta.url)),
}
export default brand
