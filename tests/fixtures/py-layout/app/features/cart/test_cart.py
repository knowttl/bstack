import unittest
from app.features.cart import total


class CartTest(unittest.TestCase):
    def test_total(self) -> None:
        self.assertEqual(total(2), 24)
