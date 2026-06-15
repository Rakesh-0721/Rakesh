import cv2
import numpy as np

# Load the image (provide path)
image = cv2.imread("image.jpg")

# Convert image to matrix (NumPy array)
matrix = np.array(image)

print("Matrix form of image:")
print(matrix)

# To check shape (height, width, color channels)
print("Shape:", matrix.shape)