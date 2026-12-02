# drishti

## What drishti is
drishti is a face recognition application with a liveness check, built to run
entirely on the device with no network call. The liveness check exists so that
the system cannot be fooled by holding up a photograph.

## How drishti is built
React Native for the application, TensorFlow Lite for on-device model inference.
Running the model locally rather than in a server keeps the face data on the
phone and lets the app work without a connection.

## Who built drishti
A team project, built during a hackathon.

## Where to find drishti
The code is at github.com/anuradha1304/drishti
