import base64
import json
import sys

import cv2
import numpy as np


def decode_image(value):
    if not isinstance(value, str):
        raise ValueError("image must be base64 text")
    raw = base64.b64decode(value, validate=True)
    image = cv2.imdecode(np.frombuffer(raw, dtype=np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("image cannot be decoded")
    return image


def perceptual_hash(image):
    return cv2.img_hash.PHash.create().compute(image).flatten()


def phash_text(hash_value):
    return "".join(f"{int(byte):08b}" for byte in hash_value.tolist())


def image_quality(image):
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    return {
        "laplacianVariance": round(float(cv2.Laplacian(gray, cv2.CV_64F).var()), 2),
        "brightnessMean": round(float(np.mean(gray)), 2),
    }


def feature_check(image_a, image_b):
    gray_a = cv2.cvtColor(image_a, cv2.COLOR_BGR2GRAY)
    gray_b = cv2.cvtColor(image_b, cv2.COLOR_BGR2GRAY)
    detector = cv2.ORB_create(nfeatures=500)
    keypoints_a, descriptors_a = detector.detectAndCompute(gray_a, None)
    keypoints_b, descriptors_b = detector.detectAndCompute(gray_b, None)
    if descriptors_a is None or descriptors_b is None:
        return {"featureMatches": 0, "matchRatio": 0.0}
    matcher = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True)
    matches = matcher.match(descriptors_a, descriptors_b)
    good = [match for match in matches if match.distance <= 45]
    denominator = max(1, min(len(keypoints_a), len(keypoints_b)))
    return {
        "featureMatches": len(good),
        "matchRatio": round(len(good) / denominator, 4),
    }


def run(payload):
    image = decode_image(payload["image"])
    result = {
        "perceptualHash": phash_text(perceptual_hash(image)),
        **image_quality(image),
        "viewpointComparisons": [],
    }
    for candidate in payload.get("comparisons", []):
        reference = decode_image(candidate["image"])
        result["viewpointComparisons"].append({
            "viewpointId": candidate["viewpointId"],
            "viewpoint": candidate.get("viewpoint"),
            **feature_check(image, reference),
        })
    return result


if __name__ == "__main__":
    try:
        request = sys.stdin.buffer.read(128 * 1024 * 1024 + 1)
        if len(request) > 128 * 1024 * 1024:
            raise ValueError("request exceeds 128 MiB")
        print(json.dumps(run(json.loads(request.decode("utf-8")))))
    except Exception as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
