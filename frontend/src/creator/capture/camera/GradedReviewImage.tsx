import React, { useMemo } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import {
  Canvas as SkiaCanvas,
  Rect as SkiaRect,
  Shader as SkiaShader,
  ImageShader as SkiaImageShader,
  useImage as useSkiaImage,
  FilterMode,
} from '@shopify/react-native-skia';
import {
  compileEffectStack,
  seedFromId,
} from '../../../../modules/thryft-media-export/src/colorPipeline';
import {
  getDevelopEffect,
  getLutImage,
  needsDevelopShader,
  developUniforms,
} from '../../../../modules/thryft-media-export/src/effectShader';
import {
  cameraEffectNodes,
  type CameraEffectId,
} from '../../core/camera/cameraEffects';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

/**
 * GradedReviewImage — the captured still rendered through the canonical
 * develop pipeline, so the post-capture review surface shows the same
 * grade the live viewfinder previewed and the editor will persist
 * (viewfinder → review → editor all bake one LUT from cameraEffectNodes).
 *
 * The parent keeps a plain <Image> underneath — while Skia decodes the
 * capture (or if the RuntimeEffect is unavailable on this surface) the
 * raw frame stays visible and the graded pass fades in on top.
 */
export function GradedReviewImage({
  uri,
  effect,
}: {
  uri: string;
  effect: CameraEffectId;
}) {
  const { width: winW, height: winH } = useWindowDimensions();
  const { t } = useAppTranslation('creator');
  const skiaImage = useSkiaImage(uri);

  const compiled = useMemo(
    () => compileEffectStack(cameraEffectNodes(effect)),
    [effect],
  );
  const useDevelop = needsDevelopShader(compiled);
  const developEffect = useDevelop ? getDevelopEffect() : null;
  const lutImage = useDevelop && developEffect ? getLutImage(compiled) : null;

  if (!skiaImage || !useDevelop || !developEffect || !lutImage) return null;

  return (
    <SkiaCanvas
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      accessibilityRole="image"
      accessibilityLabel={t('camera.gradedPhotoA11y')}
      accessibilityHint={t('camera.gradedPhotoHint')}
    >
      <SkiaRect x={0} y={0} width={winW} height={winH}>
        <SkiaShader
          source={developEffect}
          uniforms={developUniforms(compiled, 0, 0, winW, winH, seedFromId(effect))}
        >
          <SkiaImageShader
            image={skiaImage}
            fit="contain"
            rect={{ x: 0, y: 0, width: winW, height: winH }}
            tx="clamp"
            ty="clamp"
            sampling={{ filter: FilterMode.Linear }}
          />
          <SkiaImageShader
            image={lutImage}
            fit="fill"
            rect={{ x: 0, y: 0, width: lutImage.width(), height: lutImage.height() }}
            tx="clamp"
            ty="clamp"
            sampling={{ filter: FilterMode.Linear }}
          />
        </SkiaShader>
      </SkiaRect>
    </SkiaCanvas>
  );
}
