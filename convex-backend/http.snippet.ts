/**
 * Explicit dispatcher snippet for `POST /api/sync` in `convex/http.ts`.
 *
 * Inside your `httpAction` handler after parsing `{ fn, args }` from the JSON
 * body and extracting `const origin = request.headers.get("origin") ?? undefined`:
 *
 * ```ts
 * import { api } from "./_generated/api"
 * const callArgs = { ...args, origin }
 * ```
 *
 * Then paste the explicit `if / else if` chain below so Convex validates and
 * routes every public `razzmatazz:*` function without dynamic indexing.
 */
if (fn === "razzmatazz:verifyWorkspace") {
  result = await ctx.runQuery(api.razzmatazz.verifyWorkspace, callArgs)
} else if (fn === "razzmatazz:getDashboard") {
  result = await ctx.runQuery(api.razzmatazz.getDashboard, callArgs)
} else if (fn === "razzmatazz:getQuiz") {
  result = await ctx.runQuery(api.razzmatazz.getQuiz, callArgs)
} else if (fn === "razzmatazz:getResult") {
  result = await ctx.runQuery(api.razzmatazz.getResult, callArgs)
} else if (fn === "razzmatazz:createQuiz") {
  result = await ctx.runMutation(api.razzmatazz.createQuiz, callArgs)
} else if (fn === "razzmatazz:updateQuiz") {
  result = await ctx.runMutation(api.razzmatazz.updateQuiz, callArgs)
} else if (fn === "razzmatazz:moveQuizzes") {
  result = await ctx.runMutation(api.razzmatazz.moveQuizzes, callArgs)
} else if (fn === "razzmatazz:toggleFavorite") {
  result = await ctx.runMutation(api.razzmatazz.toggleFavorite, callArgs)
} else if (fn === "razzmatazz:softDeleteQuizzes") {
  result = await ctx.runMutation(api.razzmatazz.softDeleteQuizzes, callArgs)
} else if (fn === "razzmatazz:restoreQuizzes") {
  result = await ctx.runMutation(api.razzmatazz.restoreQuizzes, callArgs)
} else if (fn === "razzmatazz:permanentDeleteQuizzes") {
  result = await ctx.runMutation(
    api.razzmatazz.permanentDeleteQuizzes,
    callArgs,
  )
} else if (fn === "razzmatazz:duplicateQuiz") {
  result = await ctx.runMutation(api.razzmatazz.duplicateQuiz, callArgs)
} else if (fn === "razzmatazz:combineQuizzes") {
  result = await ctx.runMutation(api.razzmatazz.combineQuizzes, callArgs)
} else if (fn === "razzmatazz:createFolder") {
  result = await ctx.runMutation(api.razzmatazz.createFolder, callArgs)
} else if (fn === "razzmatazz:renameFolder") {
  result = await ctx.runMutation(api.razzmatazz.renameFolder, callArgs)
} else if (fn === "razzmatazz:deleteFolder") {
  result = await ctx.runMutation(api.razzmatazz.deleteFolder, callArgs)
} else if (fn === "razzmatazz:saveResult") {
  result = await ctx.runMutation(api.razzmatazz.saveResult, callArgs)
} else if (fn === "razzmatazz:deleteResult") {
  result = await ctx.runMutation(api.razzmatazz.deleteResult, callArgs)
} else if (fn === "razzmatazz:updateSettings") {
  result = await ctx.runMutation(api.razzmatazz.updateSettings, callArgs)
}
