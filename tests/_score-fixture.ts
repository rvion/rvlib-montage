// a small scored cut: three sections, a tempo change, a mark, drum letters, a record play, a dead stop, and a voice
// line the music ducks under. Its line numbers are part of the tests that read it
export const SCORED_CUT = `trailer scored
size 640x360
score tempo 120 reverb 1.2 0.2
track bass bassSaw
track keys keys volume 0.8
track beat kick
drums k=kick s=snare h=hat
duck -12dB

code
  const CHART = 'Am | F'
  export const instruments = { ...INST, keys: { ...INST.keys, vol: 0.4 } }

section intro 2bars
  play bass bass(CHART, 'pulse')
  play keys arp(CHART, [0, 1, 2, 1], 4, 4)
  mark hit at 1bar
shot open 3s
  film card
  flash at hit

section drop 2bars tempo 150
  play * ({
      bass: bass(CHART, 'drive'),
      beat: rep('k - h - s - h -', 4),
  })
  play keys "A4/8 E5/8 | C5/16"
shot drop 3.2s
  film card
  voice file voice.wav at 0.5s

section end 1bar
  play bass "A1/4 -/12"
  play beat "k -/15"
  stop at 1beat
shot out 2s
  film card
  cut fade 0.5s
`
