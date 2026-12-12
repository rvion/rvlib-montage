// rvlib-montage: the `.trailer` language and the engine that turns a cut into an mp4. The entry a program imports;
// every module stays reachable by its path (`rvlib-montage/src/<file>.ts`)
export { type Host, DEFAULT_HOST, host, setHost } from './host.ts'
export { brandWithConfig, defineMontage, forgetConfig, loadConfig, type FilmKind, type FilmTake, type MontageConfig, type ProjectCommand } from './config.ts'
export type { TrailerVoice } from './sound/brand.ts'
export { makeThumbnail, type ThumbAsk, type Thumb } from './thumbnail/make.ts'
export { BUILT_IN as THUMBNAIL_RECIPES, type ThumbnailRecipe } from './thumbnail/recipe.ts'
export { renderCard, type ThumbBrand } from './thumbnail/card.ts'
export { renderPoster } from './thumbnail/poster.ts'
export { parseTrailer, type Trailer, type TrailerError } from './grammar.ts'
export { build, load, Refused, trailerFile, type BuildOptions, type Loaded } from './build.ts'
export { trailer, type TrailerUnit, type TrailerDef } from './adapter.ts'
export { buildVerb, checkVerb, clipVerb, footageVerb, keepVerb, levelsVerb, pruneVerb, refilmOf, scoreVerb, sectionVerb, shotVerb, watchVerb } from './verbs.ts'
