const PHOTO_CHECK_VERSION = 'field-photo-checks-1';

function checkedResult(score, limit, details = {}) {
  return {
    status: 'checked',
    score,
    limit,
    checkVersion: PHOTO_CHECK_VERSION,
    ...details,
  };
}

function notCheckedResult(reason, limit = null, checkVersion = PHOTO_CHECK_VERSION) {
  return {
    status: 'not checked',
    score: null,
    limit,
    checkVersion,
    reason,
  };
}

function exactDuplicateResult(duplicatePhotoUuid, checkVersion = PHOTO_CHECK_VERSION) {
  return checkedResult(
    duplicatePhotoUuid ? 1 : 0,
    0,
    {
      checkVersion,
      duplicatePhotoUuid: duplicatePhotoUuid || null,
      finding: duplicatePhotoUuid ? 'exact duplicate' : 'no exact duplicate',
    },
  );
}

function perceptualMatchFinding({ sameVisit, differentViewpoint, differentWeek }) {
  if (sameVisit && differentViewpoint) {
    return {
      finding: 'same visit, other viewpoint',
      action: 'ask_for_another_side',
    };
  }
  if (sameVisit) {
    return {
      finding: 'near duplicate in same visit',
      action: 'retake',
    };
  }
  if (differentWeek) {
    return {
      finding: 'similar angle in another week',
      action: 'reviewer_information_only',
    };
  }
  return {
    finding: 'information only',
    action: 'reviewer_information_only',
  };
}

function imageQualityResults(metrics, settings, checkVersion = PHOTO_CHECK_VERSION) {
  const brightnessFinding = metrics.brightnessMean < settings.brightnessMin
    ? 'too dark'
    : metrics.brightnessMean > settings.brightnessMax ? 'too bright' : 'within range';
  return {
    blur: checkedResult(
      metrics.laplacianVariance,
      settings.blur,
      {
        checkVersion,
        retake: metrics.laplacianVariance < settings.blur,
      },
    ),
    brightness: checkedResult(
      metrics.brightnessMean,
      { min: settings.brightnessMin, max: settings.brightnessMax },
      {
        checkVersion,
        finding: brightnessFinding,
        retake: brightnessFinding !== 'within range',
      },
    ),
  };
}

function featureMatchResult(comparisons, viewpointId, settings, checkVersion) {
  const own = comparisons.find((candidate) => candidate.viewpointId === viewpointId);
  const other = comparisons
    .filter((candidate) => candidate.viewpointId !== viewpointId)
    .sort((left, right) => (
      right.matchRatio - left.matchRatio
      || right.featureMatches - left.featureMatches
    ))[0];
  const possibleWrongSide = Boolean(
    other
    && other.featureMatches >= settings.featureMatches
    && other.matchRatio >= settings.featureRatio
    && (!own || other.matchRatio > own.matchRatio + settings.wrongViewMargin),
  );
  const bestMatch = comparisons
    .slice()
    .sort((left, right) => (
      right.matchRatio - left.matchRatio
      || right.featureMatches - left.featureMatches
    ))[0];
  return checkedResult(
    bestMatch?.matchRatio ?? null,
    settings.featureRatio,
    {
      checkVersion,
      possibleWrongSide,
      matchedViewpoint: possibleWrongSide ? other.viewpoint : bestMatch?.viewpoint,
      candidates: comparisons,
    },
  );
}

function angularDifference(left, right) {
  const difference = Math.abs(Number(left) - Number(right)) % 360;
  return Math.min(difference, 360 - difference);
}

module.exports = {
  PHOTO_CHECK_VERSION,
  angularDifference,
  checkedResult,
  exactDuplicateResult,
  featureMatchResult,
  imageQualityResults,
  notCheckedResult,
  perceptualMatchFinding,
};
