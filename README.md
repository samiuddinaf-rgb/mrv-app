# MRV EV Carbon App

Mobile MRV prototype for EV carbon-credit use cases.

## What It Does

- Logs EV trips (date, distance, mode, Wh/km, notes)
- Calculates EV emissions, baseline emissions, and CO2 savings
- Shows dashboard summaries and trip history
- Supports ride tracking with location permissions
- Supports background ride tracking on Android/iOS
- Optionally reconciles route distance using Google Maps Directions API

## Tech Stack

- Expo + React Native + TypeScript
- Expo Router
- Expo Location
- Expo Task Manager

## Project Structure

- `app/index.tsx` main UI and ride flow
- `app/backend.ts` MRV and distance calculation helpers
- `app/ride-tracker.ts` background ride tracking logic
- `app.json` Expo app config and permissions
- `eas.json` build profiles (APK and production bundle)

## Local Setup

1. Install dependencies:

```bash
npm install
npx expo install expo-location expo-task-manager expo-file-system
```

2. Optional: add Google Maps API key (`.env`):

```bash
EXPO_PUBLIC_GOOGLE_MAPS_API_KEY=your_key_here
```

3. Start dev server:

```bash
npx expo start
```

## Build APK

1. Install EAS CLI and login:

```bash
npm install -g eas-cli
eas login
```

2. Build Android APK (internal distribution):

```bash
eas build -p android --profile preview
```

3. Build production Android App Bundle (Play Store):

```bash
eas build -p android --profile production
```

## Notes

- Background/minimized ride tracking works on Android/iOS, not web.
- Web mode is for UI testing only; location behavior is limited.
- If EAS build fails on Windows with tar permission errors, remove read-only attributes and retry with `--clear-cache`.
