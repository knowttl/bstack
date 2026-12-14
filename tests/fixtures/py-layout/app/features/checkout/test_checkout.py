import unittest
from app.features.checkout import receipt


class CheckoutTest(unittest.TestCase):
    def test_receipt(self) -> None:
        self.assertEqual(receipt(24), "Paid 24")
