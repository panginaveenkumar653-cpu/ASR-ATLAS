import base64
import json
import subprocess
import sys
import unittest
from pathlib import Path

import cv2
import numpy as np

from main import image_quality, perceptual_hash


class PhotoChecksTest(unittest.TestCase):
    def setUp(self):
        self.rng = np.random.default_rng(42)

    @staticmethod
    def encode(image):
        encoded, data = cv2.imencode(".png", image)
        if not encoded:
            raise AssertionError("OpenCV failed to encode test image")
        return base64.b64encode(data).decode("ascii")

    def run_worker(self, image, comparisons=None):
        script = Path(__file__).with_name("main.py")
        payload = {
            "image": self.encode(image),
            "comparisons": comparisons or [],
        }
        result = subprocess.run(
            [sys.executable, str(script)],
            input=json.dumps(payload),
            capture_output=True,
            text=True,
            timeout=10,
            check=True,
            shell=False,
        )
        return json.loads(result.stdout)

    def test_resized_copy_keeps_near_identical_perceptual_hash(self):
        image = np.full((128, 128, 3), 150, dtype=np.uint8)
        cv2.rectangle(image, (20, 20), (100, 100), (240, 240, 240), -1)
        resized = cv2.resize(image, (256, 256))
        distance = cv2.norm(
            perceptual_hash(image),
            perceptual_hash(resized),
            cv2.NORM_HAMMING,
        )
        self.assertLessEqual(distance, 8)

        result = self.run_worker(
            image,
            [{
                "viewpointId": "front",
                "viewpoint": "front",
                "image": self.encode(resized),
            }],
        )
        self.assertEqual(len(result["perceptualHash"]), 64)
        self.assertEqual(result["viewpointComparisons"][0]["viewpointId"], "front")

    def test_dark_and_blurred_images_produce_quality_scores(self):
        dark = np.zeros((128, 128, 3), dtype=np.uint8)
        texture = self.rng.integers(0, 256, (128, 128, 3), dtype=np.uint8)
        blurred = cv2.GaussianBlur(texture, (21, 21), 0)
        self.assertLess(image_quality(dark)["brightnessMean"], 35)
        self.assertLess(
            image_quality(blurred)["laplacianVariance"],
            image_quality(texture)["laplacianVariance"],
        )
        self.assertLess(self.run_worker(dark)["brightnessMean"], 35)


if __name__ == "__main__":
    unittest.main()
