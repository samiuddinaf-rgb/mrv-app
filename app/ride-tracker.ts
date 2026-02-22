import * as FileSystem from "expo-file-system/legacy";
import * as Location from "expo-location";
import { Platform } from "react-native";
import { calcPointDistanceKm, type LatLng } from "./backend";

type TaskBody = {
  data?: {
    locations?: Location.LocationObject[];
  };
  error?: unknown;
};

type TaskManagerLike = {
  defineTask: (
    taskName: string,
    taskExecutor: (taskBody: TaskBody) => void | Promise<void>,
  ) => void;
  isTaskDefined: (taskName: string) => boolean;
};

let taskManager: TaskManagerLike | null = null;
let taskDefinitionReady = false;

const supportsBackgroundLocationTasks = () =>
  Platform.OS !== "web" &&
  typeof Location.hasStartedLocationUpdatesAsync === "function" &&
  typeof Location.startLocationUpdatesAsync === "function" &&
  typeof Location.stopLocationUpdatesAsync === "function";

const loadTaskManager = async (): Promise<TaskManagerLike | null> => {
  if (taskManager) return taskManager;
  try {
    const moduleName = `expo-${"task-manager"}`;
    const imported = (await import(moduleName)) as unknown as TaskManagerLike;
    taskManager = imported;
    return imported;
  } catch {
    return null;
  }
};

export type RideTrackerSnapshot = {
  startedAtIso: string | null;
  lastUpdatedIso: string | null;
  distanceKm: number;
  samples: number;
  points: LatLng[];
};

export const RIDE_TRACKING_TASK = "mrv-background-ride-tracking";
const MAX_STEP_DISTANCE_KM = 0.4;
const MAX_ACCEPTED_ACCURACY_METERS = 50;
const SNAPSHOT_FILE_URI = `${FileSystem.documentDirectory ?? ""}mrv-ride-tracker.json`;

const buildEmptySnapshot = (): RideTrackerSnapshot => ({
  startedAtIso: null,
  lastUpdatedIso: null,
  distanceKm: 0,
  samples: 0,
  points: [],
});

const canPersistSnapshot = () => Boolean(FileSystem.documentDirectory) && Platform.OS !== "web";

const isLatLng = (value: unknown): value is LatLng => {
  if (!value || typeof value !== "object") return false;
  const candidate = value as { lat?: unknown; lng?: unknown };
  return typeof candidate.lat === "number" && typeof candidate.lng === "number";
};

export async function loadRideTrackerSnapshot(): Promise<RideTrackerSnapshot> {
  if (!canPersistSnapshot()) return buildEmptySnapshot();

  try {
    const info = await FileSystem.getInfoAsync(SNAPSHOT_FILE_URI);
    if (!info.exists) {
      return buildEmptySnapshot();
    }

    const raw = await FileSystem.readAsStringAsync(SNAPSHOT_FILE_URI);
    const parsed = JSON.parse(raw) as Partial<RideTrackerSnapshot>;
    const safePoints = Array.isArray(parsed.points)
      ? parsed.points.filter((point) => isLatLng(point))
      : [];

    return {
      startedAtIso: typeof parsed.startedAtIso === "string" ? parsed.startedAtIso : null,
      lastUpdatedIso: typeof parsed.lastUpdatedIso === "string" ? parsed.lastUpdatedIso : null,
      distanceKm: typeof parsed.distanceKm === "number" ? parsed.distanceKm : 0,
      samples: typeof parsed.samples === "number" ? parsed.samples : safePoints.length,
      points: safePoints,
    };
  } catch {
    return buildEmptySnapshot();
  }
}

export async function saveRideTrackerSnapshot(snapshot: RideTrackerSnapshot): Promise<void> {
  if (!canPersistSnapshot()) return;
  await FileSystem.writeAsStringAsync(SNAPSHOT_FILE_URI, JSON.stringify(snapshot));
}

export async function resetRideTrackerSnapshot(startedAtIso?: string): Promise<void> {
  const snapshot = buildEmptySnapshot();
  if (startedAtIso) {
    snapshot.startedAtIso = startedAtIso;
    snapshot.lastUpdatedIso = startedAtIso;
  }
  await saveRideTrackerSnapshot(snapshot);
}

const buildSnapshotFromLocations = (
  baseSnapshot: RideTrackerSnapshot,
  locations: Location.LocationObject[],
): RideTrackerSnapshot => {
  let distanceKm = baseSnapshot.distanceKm;
  let points = [...baseSnapshot.points];
  let samples = baseSnapshot.samples;

  for (const location of locations) {
    const accuracy = location.coords.accuracy ?? 999;
    if (accuracy > MAX_ACCEPTED_ACCURACY_METERS) {
      continue;
    }

    const nextPoint: LatLng = {
      lat: location.coords.latitude,
      lng: location.coords.longitude,
    };

    if (points.length === 0) {
      points.push(nextPoint);
      samples = 1;
      continue;
    }

    const previousPoint = points[points.length - 1];
    const stepDistanceKm = calcPointDistanceKm(previousPoint, nextPoint);
    if (
      !Number.isFinite(stepDistanceKm) ||
      stepDistanceKm <= 0 ||
      stepDistanceKm > MAX_STEP_DISTANCE_KM
    ) {
      continue;
    }

    distanceKm += stepDistanceKm;
    points.push(nextPoint);
    samples += 1;
  }

  return {
    ...baseSnapshot,
    distanceKm,
    points,
    samples,
    lastUpdatedIso: new Date().toISOString(),
  };
};

const ensureTaskDefinition = async (): Promise<boolean> => {
  if (!supportsBackgroundLocationTasks()) {
    return false;
  }

  const loadedTaskManager = await loadTaskManager();
  if (!loadedTaskManager) return false;
  if (taskDefinitionReady || loadedTaskManager.isTaskDefined(RIDE_TRACKING_TASK)) {
    taskDefinitionReady = true;
    return true;
  }

  loadedTaskManager.defineTask(RIDE_TRACKING_TASK, async ({ data, error }) => {
    if (error) return;

    const payload = data as { locations?: Location.LocationObject[] } | undefined;
    const locations = payload?.locations ?? [];
    if (locations.length === 0) return;

    const currentSnapshot = await loadRideTrackerSnapshot();
    const updatedSnapshot = buildSnapshotFromLocations(currentSnapshot, locations);
    await saveRideTrackerSnapshot(updatedSnapshot);
  });

  taskDefinitionReady = true;
  return true;
};

if (supportsBackgroundLocationTasks()) {
  void ensureTaskDefinition();
}

export async function isBackgroundRideTrackerRunning(): Promise<boolean> {
  if (!supportsBackgroundLocationTasks()) {
    return false;
  }
  return Location.hasStartedLocationUpdatesAsync(RIDE_TRACKING_TASK);
}

export async function startBackgroundRideTracker(): Promise<void> {
  if (!supportsBackgroundLocationTasks()) {
    throw new Error("Background location tasks are not supported on this platform.");
  }
  const isTaskReady = await ensureTaskDefinition();
  if (!isTaskReady) {
    throw new Error("expo-task-manager is not installed.");
  }
  const alreadyRunning = await isBackgroundRideTrackerRunning();
  if (alreadyRunning) return;

  const options: Location.LocationTaskOptions = {
    accuracy: Location.Accuracy.BestForNavigation,
    distanceInterval: 4,
    timeInterval: 3000,
    deferredUpdatesDistance: 0,
    deferredUpdatesInterval: 0,
    pausesUpdatesAutomatically: false,
    activityType: Location.ActivityType.AutomotiveNavigation,
    showsBackgroundLocationIndicator: true,
  };

  if (Platform.OS === "android") {
    options.foregroundService = {
      notificationTitle: "MRV ride tracking active",
      notificationBody: "Distance is being measured while the app is in background.",
      notificationColor: "#53E9C6",
    };
  }

  await Location.startLocationUpdatesAsync(RIDE_TRACKING_TASK, options);
}

export async function stopBackgroundRideTracker(): Promise<void> {
  if (!supportsBackgroundLocationTasks()) {
    return;
  }
  const running = await isBackgroundRideTrackerRunning();
  if (!running) return;
  await Location.stopLocationUpdatesAsync(RIDE_TRACKING_TASK);
}
