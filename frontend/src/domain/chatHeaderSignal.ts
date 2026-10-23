/**
 * What a chat header is allowed to say about the people in it.
 *
 * The chat header used to receive a free-form `subtitle: string`. Anything could be put in
 * it, and in the common case what got put in it was a generic catalogue label
 * (`messaging:chat.marketplaceChatLabel`) shown because nothing else was known. A line that
 * can hold anything is how a surface ends up saying nothing while looking like it is saying
 * something.
 *
 * The reference keeps this narrower. `com.ebay.mobile.memberchat.inbox.chat.conversation.domain.TitleBar`
 * (base.apk, evidence ev_8358d1922512131f88124d28d8bc5470c6637385bc16264f811d729f8332ea79,
 * field_count 12) carries identity fields - `title`, `titleAccessibility`, `userAvatarUrl`,
 * `userInitials`, `isMemberConversation` - plus one `signal` typed
 * `com.ebay.mobile.memberchat.shared.data.Signal`, whose own shape is two fields: `label`
 * (java.lang.String) and `type` (`SignalType`). One authored label plus a discriminator: the
 * header states one thing, and states what kind of thing it is. `MemberConversation`
 * (ev_60cb0403e2ce020480185d43621b3c9994690aaf6e35109820f7e37a86836125, field_count 9) is
 * the same shape at the screen level - titleBar, itemCard, messages, footer, each composed
 * upstream.
 *
 * `titleAccessibility` is a second authored string next to `title`, not a decoration: a header
 * that is read out loud needs a phrase that names what a number is. `spoken` here serves the
 * same purpose and is only present when the visible text would be ambiguous without it.
 *
 * Kind is not presentation. It says which claim the line is making about this conversation, so
 * a renderer can decide what evidence a claim needs - a peer's record gets the star glyph the
 * seller card uses, a live presence fact does not, and a trust mark is never drawn for a claim
 * the backend never made.
 */

export type ChatHeaderSignalKind =
  /** The other participant is composing a message right now. */
  | 'typing'
  /** The backend reports the peer connected, or last seen at a recorded time. */
  | 'presence'
  /** The peer's published seller record: what buyers said about them. */
  | 'standing'
  /** A group's size - the only thing a group header can truthfully state by itself. */
  | 'members'
  /** Nothing the system can state. The header shows its neutral label and invents nothing. */
  | 'none';

export interface ChatHeaderSignal {
  kind: ChatHeaderSignalKind;
  /** The phrase the header renders. */
  text: string;
  /**
   * What a screen reader hears. Only carried when the visible phrase needs naming to be
   * understood - a bare "4.6 · 34" is not a rating until something says it is a rating out
   * of five, from published reviews.
   */
  spoken?: string;
}
