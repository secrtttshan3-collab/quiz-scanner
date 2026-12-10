// OpenCV.js exposes `then`, so it must never be the value of an `await import()`.
// Boxing it here keeps the lazily loaded module an ordinary one.
import cv from '@techstark/opencv-js';

export const box: { cv: any } = { cv };
