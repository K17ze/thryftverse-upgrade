/**
 * TransformChrome — the grammar for the transient marks that sit OVER content
 * while a layer is selected, dragged, resized or cropped.
 *
 * Why one module exists: the selection outline (LayerRenderer), the resize
 * handles and their rotation stem (SelectionHandles), the alignment and
 * safe-margin lines (AlignmentGuides) and the crop frame (cropSheetStyles)
 * are four subsystems that each picked its own weight and colour. On a text
 * layer being pinch-sized they are all on screen at once — a 2pt brand
 * rectangle around the glyphs, a 16pt brand stem line above the box, four
 * permanent 1pt margin rules and brand centrelines — and the composite reads
 * as a page covered in reference rules instead of a composition being edited.
 * The reference apps do not stack their chrome this way.
 *
 * Evidence (read from the reference artifacts held in .flagship/oct13-rea on
 * 2026-10-26, with the retained tools in .flagship/oct13-rea/tools:
 * resources.arsc decoded by tools/dump_arsc_dimens.py, class descriptors by
 * tools/dex-class-scan.py. Numbers below are quoted from those tables.)
 *
 *   com.pinterest (8,872 named values)
 *     cropper_handle_corner_size            = 8dp    ← the crop affordance is a corner mark
 *     cropper_handle_corner_padding         = 10dp
 *     cropper_overlay_corner_radius         = 8dp
 *     mask_crop_rect_stroke_width           = 2dp
 *     mask_crop_corner_stroke_width         = 8dp    ← corners are 4× the perimeter weight
 *     cutout_editor_mask_stroke_width       = 1.5dp
 *     cutout_editor_mask_stroke_dash_pattern= 5dp    ← a boundary over content is dashed
 *     idea_pin_canvas_cropper_stroke_width  = 2dp    ← a canvas CONTAINER border
 *     flashlight_cropper_border_size        = 2dp    ← a canvas CONTAINER border
 *     button_toggle_selected_border_weight  = 2dp    ← a selected CONTROL
 *     callout_border_width / collapse_preview_image_border_width = 1dp
 *   com.ebay.mobile
 *     camera_focus_thickness                = 0.9dp  ← the only sub-1dp on-media mark in any table
 *     m3_comp_outlined_text_field_focus_outline_width = 2dp (control focus)
 *     m3_card_stroke_width / button_stroke_width / *_outline_width = 1dp
 *   com.depop
 *     no named crop or selection stroke at all; the M3 baselines it does carry are 1dp
 *     (m3_btn_stroke_size, m3_card_stroke_width).
 *   com.instagram.android (decompiled jadx tree at
 *     .flagship/oct13-rea/tmp_ig_java — instagram/features/creation/photo/crop/
 *     CropHighlightView + its delegate X/C01110Ayu, installed by the crop
 *     screen X/C0Auy)
 *     the crop "darken" paint is configured in C01110Ayu's constructor:
 *     Paint.setColor(<2130969269>) then Paint.setAlpha(204) — 204/255 =
 *     0.80 — and A00() draws the four outside-crop dim bands with that
 *     paint. The crop screen then swaps only the colour via
 *     CropHighlightView.setDarkenPaintColor(2131099736); the colour
 *     resource itself is not in the retained dump, so 0.80 is the last
 *     alpha the code sets explicitly.
 *     → measured disagreement, kept visible rather than averaged:
 *     our crop.dimColor is rgba(0,0,0,0.40) (transformChrome.ts:138) —
 *     half Instagram's 0.80. The kit cropper's 40% dim (f70423i above)
 *     is the nearer neighbour; Instagram sits at the dark end.
 *
 * The classes that own those surfaces exist in the same artifact:
 * com.pinterest.kit.view.ImageCropperLayout,
 * com.pinterest.shuffles.cutout.editor.ui.select.CropRectContainer +
 * MaskedImageView, com.pinterest.feature.ideaPinCreation.canvas.view.
 * IdeaPinCreationCanvasCropperContainer + IdeaPinCreationAspectRatioSelector.
 *
 * Second pass (same day, `rea` 6.3.0 CLI through its bundled JADX bridge —
 * `rea inspect-android-class` / `rea inspect-android-method`, Evidence
 * ev_20d0d271d16c15896f833751a0ef4f2426eea48f5b5ea165887584cde73f0733 and
 * the method dumps beside it). com.pinterest.kit.view.ImageCropperLayout is a
 * 19-field / 16-method custom ViewGroup whose whole crop UI is thirteen canvas
 * operations in dispatchDraw plus three Paints configured in c():
 *   f70423i  Paint(FILL, 1711276032 = rgba(0,0,0,0.40))  → the four dim bands
 *   f70425k  Paint(FILL,  201326592 = rgba(0,0,0,0.05))  → a wash inside the rect
 *   f70424j  Paint(FILL, -1 = opaque white)               → the corner handles
 *   f70418d  = 17.0f × density,  f70419e = 5.0f × density → arm length / arm thickness
 *   f70417c  = 26dp,  f70416b = 50dp                     → touch bands
 *   ScaleGestureDetector (quickScale off) + onInterceptTouchEvent + one hit-test
 *   method: a single gesture surface, not a gesture per handle.
 * There is NO stroked rectangle and NO grid in this class. The boundary is
 * expressed by the dim, the wash and the corner arms; the handles are filled
 * 17dp×5dp white L arms built from two filled rects, not outlined squares.
 * The dimension names quoted above therefore describe the mask/cutout variants
 * (CropRectContainer, MaskedImageView, the idea-pin canvas), not this class —
 * which is why the two sources must be read together rather than averaged.
 *
 * Three rules follow, and they are the rules this module encodes:
 *   1. A line that sits over content is neutral and 1dp-1.5dp. 2dp is what
 *      the references spend on a focused control or a canvas container, never
 *      on the outline of the thing being edited. Brand belongs on controls
 *      (handles, chips); it never tints the content's own boundary.
 *   2. Corner marks carry the affordance; the perimeter is quieter than them,
 *      and in the strongest observed case it is not drawn at all. The kit
 *      cropper expresses the boundary as a 40% dim plus 17dp×5dp filled corner
 *      arms. Where a mask variant does name a line, its corner stroke (8dp) is
 *      four times its rectangle stroke (2dp), and its rest-state boundary is
 *      dashed at 1.5dp. A solid full-perimeter line at the same weight as its
 *      corners is the inverse of that hierarchy — which is what this app had.
 *   3. Transient chrome withdraws while a finger is doing the work and
 *      returns on settle. A guide is feedback about a snap, not a frame that
 *      lives on the canvas.
 *
 * Not device-verified: these are the weights and choreography the evidence
 * supports, applied to our renderer. The on-device pass is still open
 * (docs/research/editor-media-department-audit-2026-10-26.md, Stage 0).
 */
import { Stroke } from '../../theme/designTokens';

export const TransformChrome = {
  /** The outline that says "this layer is the one selected". Neutral
   *  hairline over media — ScrimChrome.thumbnailEdge is the same value the
   *  timeline's unselected clip edge uses — at the 1dp the reference tables
   *  reserve for anything drawn on top of content. It fades out for the
   *  duration of a pinch/corner-drag/pan/rotate and returns when the gesture
   *  commits, so sizing text shows the text. A locked layer keeps the themed
   *  warning ink, because that is a state, not a selection. */
  outline: {
    width: Stroke.standard,
    color: 'rgba(255,255,255,0.55)',
    idleAlpha: 1,
    activeAlpha: 0,
  },
  /** The connector between a layer's edge and its rotation handle. It is
   *  part of a control, so it may keep the control's colour, but at rest it
   *  was a full-strength 16pt line above every selected text block. It now
   *  reads at 0.35 until a rotation actually begins. */
  handleStem: {
    idleAlpha: 0.35,
    activeAlpha: 1,
  },
  /** Safe-margin rules. They are composition guidance, so they exist while
   *  composing and not while looking at the work: 0 at rest, 0.22 while a
   *  transform is live. Center and smart guides keep brand ink because they
   *  fire only at a snap, which is the one moment brand is doing its job. */
  safeMargin: {
    width: Stroke.hairline,
    idleAlpha: 0,
    activeAlpha: 0.22,
  },
  /** Center and snap guides keep brand ink and the hairline weight: they
   *  appear only while a layer is being moved and only at a snap, which is
   *  the one moment brand is doing its job as feedback rather than as
   *  decoration. 0.35 is what they already drew; it is named here so the
   *  editor has one number for it. */
  guide: {
    centerAlpha: 0.35,
    smartAlpha: 0.35,
  },
  /** Crop chrome, rewritten against the decompiled reference implementation on
   *  the second RE pass (see the header). The observed anatomy is: four filled
   *  dim rects at 40% black, a 5%-black wash inside the crop rect, and white
   *  filled corner arms 17dp long × 5dp thick — and NO perimeter line at all.
   *  So the boundary here is drawn only while the crop is being moved (1dp
   *  neutral, 0.85), the corner arms are constant opaque white like the
   *  reference's Paint(FILL, -1), and the dim is 0.40 not our generic media
   *  scrim 0.60. The rule-of-thirds grid is our own affordance — that class
   *  draws no grid — and keeps its 0.12→0.35 ramp. */
  crop: {
    dimColor: 'rgba(0,0,0,0.40)',
    frameWidth: Stroke.standard,
    frameIdleAlpha: 0,
    frameActiveAlpha: 0.85,
    cornerArmLength: 17,
    cornerArmThickness: 5,
    cornerIdleAlpha: 1,
    cornerActiveAlpha: 1,
    gridIdleAlpha: 0.12,
    gridActiveAlpha: 0.35,
    reticleWidth: Stroke.standard,
    reticleIdleAlpha: 0.45,
    reticleActiveAlpha: 0.9,
  },
} as const;
