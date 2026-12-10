import { z } from "zod"
import { sessionAuthorization, type InnertubeClient, type SignedIn } from "./client"
import { findValues, isRecord } from "./walk"
import { parseWatchNext } from "./watch"

export interface LikeActions {
  /** Opaque `perform_comment_action` parameters for liking the comment. */
  like: string
  unlike: string
  liked: boolean
}

const commentViewModelSchema = z.object({
  commentId: z.string(),
  toolbarStateKey: z.string(),
  toolbarSurfaceKey: z.string(),
})

const toolbarStateSchema = z.object({ key: z.string(), likeState: z.string().optional() })

const toolbarSurfaceSchema = z.object({
  key: z.string(),
  likeCommand: z.unknown(),
  unlikeCommand: z.unknown(),
})

const actionSchema = z.object({ action: z.string() })

const resolvedSchema = z.object({
  endpoint: z.object({ watchEndpoint: z.object({ params: z.string() }) }),
})

const actionResultSchema = z.object({
  actionResults: z.array(z.object({ status: z.string().optional() })).optional(),
})

function actionIn(command: unknown) {
  for (const value of findValues({ command }, "performCommentActionEndpoint")) {
    const parsed = actionSchema.safeParse(value)
    if (parsed.success) return parsed.data.action
  }
  return undefined
}

function entityByKey(json: unknown, payloadName: string, key: string) {
  for (const value of findValues(json, payloadName)) {
    if (isRecord(value) && value.key === key) return value
  }
  return undefined
}

/**
 * Finds the like and unlike actions for one comment in a signed-in comments page.
 * Signed-out pages carry a sign-in prompt instead, so they return null.
 */
export function findLikeActions(json: unknown, commentId: string): LikeActions | null {
  for (const value of findValues(json, "commentViewModel")) {
    const view = commentViewModelSchema.safeParse(value)
    if (!view.success || view.data.commentId !== commentId) continue
    const surface = toolbarSurfaceSchema.safeParse(
      entityByKey(json, "engagementToolbarSurfaceEntityPayload", view.data.toolbarSurfaceKey),
    )
    if (!surface.success) return null
    const like = actionIn(surface.data.likeCommand)
    const unlike = actionIn(surface.data.unlikeCommand)
    if (!like || !unlike) return null
    const state = toolbarStateSchema.safeParse(
      entityByKey(json, "engagementToolbarStateEntityPayload", view.data.toolbarStateKey),
    )
    return { like, unlike, liked: state.success && state.data.likeState === "TOOLBAR_LIKE_STATE_LIKED" }
  }
  return null
}

export class LikeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "LikeError"
  }
}

/**
 * Likes and unlikes comments as the signed-in viewer. Each comment's actions are
 * fetched once, from the comment section YouTube shows for a link to that comment,
 * where the linked comment comes first.
 */
export class CommentLiker {
  private readonly actions = new Map<string, Promise<LikeActions>>()

  constructor(
    private readonly client: InnertubeClient,
    private readonly readCookies: () => string,
    private readonly origin: string,
  ) {}

  get available() {
    return this.client.account !== undefined
  }

  private async signedIn(): Promise<SignedIn> {
    const account = this.client.account
    const authorization = await sessionAuthorization(this.readCookies(), this.origin)
    if (!account || !authorization) throw new LikeError("Sign in to YouTube to like comments")
    return { account, authorization }
  }

  /** Whether the viewer has already liked the comment. */
  async liked(videoId: string, commentId: string) {
    return (await this.load(videoId, commentId)).liked
  }

  private load(videoId: string, commentId: string) {
    const cached = this.actions.get(commentId)
    if (cached) return cached
    const loading = this.fetchActions(videoId, commentId)
    this.actions.set(commentId, loading)
    loading.catch(() => this.actions.delete(commentId))
    return loading
  }

  private async fetchActions(videoId: string, commentId: string) {
    const auth = await this.signedIn()
    const url = `${this.origin}/watch?v=${encodeURIComponent(videoId)}&lc=${encodeURIComponent(commentId)}`
    const resolved = resolvedSchema.safeParse(await this.client.post("navigation/resolve_url", { url }, undefined, auth))
    if (!resolved.success) throw new LikeError("YouTube couldn't find this comment")
    const watch = parseWatchNext(
      await this.client.post("next", { videoId, params: resolved.data.endpoint.watchEndpoint.params }, undefined, auth),
    )
    if (!watch.commentsToken) throw new LikeError("Comments are turned off for this video")
    const page = await this.client.post("next", { continuation: watch.commentsToken }, undefined, auth)
    const actions = findLikeActions(page, commentId)
    if (!actions) throw new LikeError("YouTube didn't offer a like button for this comment")
    return actions
  }

  /** Likes or unlikes a comment. Resolves to the comment's new liked state. */
  async setLiked(videoId: string, commentId: string, liked: boolean) {
    const actions = await this.load(videoId, commentId)
    if (actions.liked === liked) return liked
    const auth = await this.signedIn()
    const json = await this.client.post(
      "comment/perform_comment_action",
      { actions: [liked ? actions.like : actions.unlike] },
      undefined,
      auth,
    )
    const result = actionResultSchema.safeParse(json)
    const failed = result.success && result.data.actionResults?.some((r) => r.status && r.status !== "STATUS_SUCCEEDED")
    if (failed) throw new LikeError("YouTube didn't accept the like")
    actions.liked = liked
    return liked
  }
}
