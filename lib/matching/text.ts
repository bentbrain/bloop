const STOPWORDS = new Set(
  `a about above after again against all also am an and any are aren't as at be because been before being below
  between both but by can can't cannot could couldn't did didn't do does doesn't doing don't down during each even
  ever every few for from further get gets getting got had hadn't has hasn't have haven't having he he'd he'll he's
  her here here's hers herself him himself his how how's i i'd i'll i'm i've if in into is isn't it it's its itself
  just let's like literally lol lmao me more most much mustn't my myself no nor not now of off on once one only or
  other ought our ours ourselves out over own really same say says she she'd she'll she's should shouldn't so some
  still such than that that's the their theirs them themselves then there there's these they they'd they'll they're
  they've thing things think this those through to too under until up us very video videos was wasn't watch watching
  way we we'd we'll we're we've well were weren't what what's when when's where where's which while who who's whom
  why why's will with won't would wouldn't yeah yes yet you you'd you'll you're you've your yours yourself
  yourselves gonna wanna gotta know make made makes see seen thanks thank love loved great good best part guy guys
  man people time times actually always never going channel content watched wow omg haha hahaha bro dude
  yay ooh damn nice cool awesome`.split(/\s+/),
)

function stem(word: string) {
  if (word.length > 5 && word.endsWith("ing")) return word.slice(0, -3)
  if (word.length > 4 && word.endsWith("ed")) return word.slice(0, -2)
  if (word.length > 4 && word.endsWith("es")) return word.slice(0, -2)
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1)
  return word
}

/** Lowercased content words with light stemming. Numbers are kept, since they often anchor a moment. */
export function tokenize(text: string) {
  const words = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .match(/[\p{L}\p{N}']+/gu)
  if (!words) return []
  const tokens: string[] = []
  for (const raw of words) {
    const word = raw.replace(/^'+|'+$/g, "")
    if (word.length < 3 || STOPWORDS.has(word)) continue
    tokens.push(stem(word))
  }
  return tokens
}

/** Tokens plus adjacent pairs, so "neural network" also matches as one feature. */
export function features(text: string) {
  const tokens = tokenize(text)
  const result = [...tokens]
  for (let i = 0; i + 1 < tokens.length; i++) result.push(`${tokens[i]}_${tokens[i + 1]}`)
  return result
}
