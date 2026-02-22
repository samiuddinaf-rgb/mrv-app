import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Linking,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { getGoogleMapsRouteDistanceKm } from "./backend";
import {
  isBackgroundRideTrackerRunning,
  loadRideTrackerSnapshot,
  resetRideTrackerSnapshot,
  startBackgroundRideTracker,
  stopBackgroundRideTracker,
} from "./ride-tracker";

type Mode = "grid" | "solar" | "hybrid";

type Trip = {
  id: string;
  date: string;
  distanceKm: number;
  mode: Mode;
  whPerKm: number;
  note?: string;
};

type TripWithCalcs = Trip & {
  kwhUsed: number;
  co2EvG: number;
  co2BaselineG: number;
  co2SavedG: number;
};

type EmissionFactors = {
  gridGPerKwh: number;
  solarGPerKwh: number;
  hybridGPerKwh: number;
  versionLabel: string;
  dateAdded: string;
};

const emissionFactors: EmissionFactors = {
  gridGPerKwh: 430,
  solarGPerKwh: 35,
  hybridGPerKwh: 220,
  versionLabel: "EF_v1.0",
  dateAdded: "2025-10-15",
};

const BASELINE_PETROL_G_PER_KM = 140;

const sampleTrips: Trip[] = [
  {
    id: "t1",
    date: "2025-12-03",
    distanceKm: 22.4,
    mode: "hybrid",
    whPerKm: 41,
    note: "Student shuttle loop",
  },
  {
    id: "t2",
    date: "2025-12-01",
    distanceKm: 18.6,
    mode: "grid",
    whPerKm: 42,
    note: "Campus errands",
  },
  {
    id: "t3",
    date: "2025-11-30",
    distanceKm: 12.1,
    mode: "solar",
    whPerKm: 37,
    note: "Lab pickup",
  },
  {
    id: "t4",
    date: "2025-11-28",
    distanceKm: 31.7,
    mode: "grid",
    whPerKm: 45,
    note: "Field survey",
  },
  {
    id: "t5",
    date: "2025-11-26",
    distanceKm: 15.3,
    mode: "hybrid",
    whPerKm: 40,
    note: "Downtown outreach",
  },
];

type Totals = {
  distance: number;
  kwh: number;
  co2SavedG: number;
  co2BaselineG: number;
};

const formatNumber = (value: number, digits = 0) => {
  if (!Number.isFinite(value)) {
    return "--";
  }
  const fixed = value.toFixed(digits);
  return fixed.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
};

const getEmissionFactor = (mode: Mode, factors: EmissionFactors) => {
  if (mode === "solar") return factors.solarGPerKwh;
  if (mode === "hybrid") return factors.hybridGPerKwh;
  return factors.gridGPerKwh;
};

const enrichTrip = (trip: Trip, factors: EmissionFactors): TripWithCalcs => {
  const kwhUsed = (trip.distanceKm * trip.whPerKm) / 1000;
  const factor = getEmissionFactor(trip.mode, factors);
  const co2EvG = kwhUsed * factor;
  const co2BaselineG = trip.distanceKm * BASELINE_PETROL_G_PER_KM;
  const co2SavedG = Math.max(co2BaselineG - co2EvG, 0);
  return { ...trip, kwhUsed, co2EvG, co2BaselineG, co2SavedG };
};

const computeTotals = (trips: TripWithCalcs[]): Totals =>
  trips.reduce(
    (acc, trip) => ({
      distance: acc.distance + trip.distanceKm,
      kwh: acc.kwh + trip.kwhUsed,
      co2SavedG: acc.co2SavedG + trip.co2SavedG,
      co2BaselineG: acc.co2BaselineG + trip.co2BaselineG,
    }),
    { distance: 0, kwh: 0, co2SavedG: 0, co2BaselineG: 0 },
  );

const palette = {
  background: "#050A12",
  surface: "#0C172B",
  surfaceAlt: "#111E38",
  primary: "#53E9C6",
  blue: "#73A4FF",
  amber: "#F5C76A",
  pink: "#F07FB4",
  ink: "#0D0F14",
  text: "#E8F1FF",
  muted: "#8AA1C0",
  border: "#192845",
};

const modeStyles: Record<Mode, { backgroundColor: string }> = {
  grid: { backgroundColor: palette.blue },
  solar: { backgroundColor: palette.primary },
  hybrid: { backgroundColor: palette.amber },
};

type ScreenKey = "dashboard" | "add" | "history" | "factors";

const navItems: { key: ScreenKey; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: "dashboard", label: "Dashboard", icon: "speedometer" },
  { key: "add", label: "Add Trip", icon: "add-circle" },
  { key: "history", label: "History", icon: "time" },
  { key: "factors", label: "EF Settings", icon: "leaf" },
];

export default function Index() {
  const [screen, setScreen] = useState<ScreenKey>("dashboard");
  const [trips, setTrips] = useState<Trip[]>(sampleTrips);

  const tripCalcs = useMemo(() => trips.map((t) => enrichTrip(t, emissionFactors)), [trips]);
  const totals = useMemo(() => computeTotals(tripCalcs), [tripCalcs]);

  const handleAddTrip = (payload: Omit<Trip, "id">) => {
    const newTrip: Trip = { ...payload, id: String(Date.now()) };
    setTrips((prev) => [newTrip, ...prev]);
    Alert.alert("Trip added", "Stored locally. Wire this action to Firestore when ready.");
    setScreen("dashboard");
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" />
      <View style={styles.appBg}>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.brand}>MRV | EV Carbon</Text>
            <Text style={styles.subtitle}>Live carbon accounting for fleet-scale pilots</Text>
          </View>
          <View style={styles.versionPill}>
            <Ionicons name="shield-checkmark" size={16} color={palette.primary} />
            <Text style={styles.versionText}>{emissionFactors.versionLabel}</Text>
          </View>
        </View>

        <View style={styles.navBar}>
          {navItems.map((item) => {
            const isActive = item.key === screen;
            return (
              <TouchableOpacity
                key={item.key}
                style={[styles.navItem, isActive && styles.navItemActive]}
                onPress={() => setScreen(item.key)}
              >
                <Ionicons
                  name={item.icon}
                  size={20}
                  color={isActive ? palette.ink : palette.muted}
                  style={styles.navIcon}
                />
                <Text style={[styles.navLabel, isActive && styles.navLabelActive]}>{item.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.screenBody}>
          {screen === "dashboard" && <DashboardScreen totals={totals} trips={tripCalcs} factors={emissionFactors} />}
          {screen === "add" && <AddTripScreen factors={emissionFactors} onAddTrip={handleAddTrip} />}
          {screen === "history" && <TripHistoryScreen trips={tripCalcs} />}
          {screen === "factors" && <EmissionFactorsScreen factors={emissionFactors} />}
        </View>
      </View>
    </SafeAreaView>
  );
}

function DashboardScreen({
  totals,
  trips,
  factors,
}: {
  totals: Totals;
  trips: TripWithCalcs[];
  factors: EmissionFactors;
}) {
  const sortedTrips = [...trips].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 6);
  const highestDistance = sortedTrips.reduce((max, trip) => Math.max(max, trip.distanceKm), 0) || 1;

  const savingsRate =
    totals.co2BaselineG > 0 ? Math.round((totals.co2SavedG / totals.co2BaselineG) * 100) : 0;

  return (
    <ScrollView contentContainerStyle={styles.scrollPad} showsVerticalScrollIndicator={false}>
      <View style={styles.heroCard}>
        <View style={styles.heroLeft}>
          <Text style={styles.heroLabel}>Real-time MRV</Text>
          <Text style={styles.heroTitle}>Electric miles tracked, carbon saved.</Text>
          <View style={styles.heroMetaRow}>
            <MetaPill icon="sparkles" label="Pakistan pilot" />
            <MetaPill icon="pulse" label="Data quality: Ready" />
          </View>
          <View style={styles.heroStatsRow}>
            <HeroStat label="Distance" value={`${formatNumber(totals.distance, 1)} km`} />
            <HeroStat label="CO2 saved" value={`${formatNumber(totals.co2SavedG / 1000, 1)} kg`} />
          </View>
        </View>
        <View style={styles.heroRight}>
          <View style={styles.heroBubbleLarge} />
          <View style={styles.heroBubbleSmall} />
          <Text style={styles.heroBadge}>Version {factors.versionLabel}</Text>
          <Text style={styles.heroDate}>Updated {factors.dateAdded}</Text>
        </View>
      </View>

      <View style={styles.metricRow}>
        <MetricCard
          icon="leaf"
          title="CO2 saved"
          value={`${formatNumber(totals.co2SavedG / 1000, 1)} kg`}
          subtitle="Versus petrol baseline"
          accent={palette.primary}
        />
        <MetricCard
          icon="flash"
          title="Energy used"
          value={`${formatNumber(totals.kwh, 1)} kWh`}
          subtitle="EV battery draw"
          accent={palette.amber}
        />
      </View>
      <View style={styles.metricRow}>
        <MetricCard
          icon="trail-sign-outline"
          title="Distance"
          value={`${formatNumber(totals.distance, 1)} km`}
          subtitle="Recorded trips"
          accent={palette.blue}
        />
        <MetricCard
          icon="shield-checkmark"
          title="Baseline avoided"
          value={`${savingsRate}%`}
          subtitle="Savings vs petrol"
          accent={palette.pink}
        />
      </View>

      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Trend (last {sortedTrips.length} trips)</Text>
          <Text style={styles.cardSubtitle}>km per trip and carbon kept out of the air</Text>
        </View>
        <View style={styles.trendRow}>
          {sortedTrips.map((trip) => {
            const heightPct = Math.max(18, Math.min(100, (trip.distanceKm / highestDistance) * 100));
            return (
              <View key={trip.id} style={styles.trendItem}>
                <View style={[styles.trendBar, { height: `${heightPct}%` }]}>
                  <View
                    style={[
                      styles.trendBarFill,
                      trip.mode === "solar"
                        ? { backgroundColor: palette.primary }
                        : trip.mode === "hybrid"
                          ? { backgroundColor: palette.amber }
                          : { backgroundColor: palette.blue },
                    ]}
                  />
                </View>
                <Text style={styles.trendLabel}>{trip.mode}</Text>
                <Text style={styles.trendValue}>{formatNumber(trip.co2SavedG / 1000, 1)} kg</Text>
              </View>
            );
          })}
        </View>
      </View>

      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Audit snapshot</Text>
          <Text style={styles.cardSubtitle}>Inputs, factors, and quick justifications</Text>
        </View>
        <View style={styles.auditRow}>
          <AuditBlock
            label="Factors"
            value={`${factors.gridGPerKwh}/${factors.solarGPerKwh}/${factors.hybridGPerKwh} g/kWh`}
            hint="grid / solar / hybrid"
            icon="analytics"
          />
          <AuditBlock
            label="Baseline"
            value={`${BASELINE_PETROL_G_PER_KM} g/km`}
            hint="Petrol scooter assumption"
            icon="speedometer"
          />
          <AuditBlock
            label="Data coverage"
            value={`${trips.length} trips`}
            hint="Ready to sync to Firestore"
            icon="cloud-upload"
          />
        </View>
      </View>
    </ScrollView>
  );
}

function AddTripScreen({
  factors,
  onAddTrip,
}: {
  factors: EmissionFactors;
  onAddTrip: (trip: Omit<Trip, "id">) => void;
}) {
  const googleMapsApiKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";
  const hasGoogleMapsKey = googleMapsApiKey.length > 0;

  const [mode, setMode] = useState<Mode>("grid");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [distance, setDistance] = useState("");
  const [whPerKm, setWhPerKm] = useState("40");
  const [note, setNote] = useState("Evening deliveries");
  const [isTracking, setIsTracking] = useState(false);
  const [isResolvingGoogle, setIsResolvingGoogle] = useState(false);
  const [trackedDistanceKm, setTrackedDistanceKm] = useState(0);
  const [gpsSamples, setGpsSamples] = useState(0);
  const [distanceSource, setDistanceSource] = useState<"manual" | "gps" | "google_maps">("manual");
  const [trackerNotice, setTrackerNotice] = useState<string | null>(null);
  const [rideStartedAt, setRideStartedAt] = useState<string | null>(null);

  const promptOpenSettings = (message: string) => {
    Alert.alert("Location access needed", message, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Open Settings",
        onPress: () => {
          void Linking.openSettings();
        },
      },
    ]);
  };

  useEffect(() => {
    let isMounted = true;

    const syncSnapshotOnMount = async () => {
      const [running, snapshot] = await Promise.all([
        isBackgroundRideTrackerRunning(),
        loadRideTrackerSnapshot(),
      ]);
      if (!isMounted) return;

      setTrackedDistanceKm(snapshot.distanceKm);
      setGpsSamples(snapshot.samples);
      if (snapshot.distanceKm > 0) {
        setDistance(snapshot.distanceKm.toFixed(2));
        setDistanceSource("gps");
      }
      if (snapshot.startedAtIso) {
        setRideStartedAt(new Date(snapshot.startedAtIso).toLocaleTimeString());
      }
      if (running) {
        setIsTracking(true);
        setTrackerNotice(
          "Ride resumed. Tracking is active and will continue in background.",
        );
      }
    };

    void syncSnapshotOnMount();
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (!isTracking) return;

    const syncSnapshot = async () => {
      const snapshot = await loadRideTrackerSnapshot();
      setTrackedDistanceKm(snapshot.distanceKm);
      setGpsSamples(snapshot.samples);
      setDistance(snapshot.distanceKm.toFixed(2));
      if (snapshot.startedAtIso) {
        setRideStartedAt(new Date(snapshot.startedAtIso).toLocaleTimeString());
      }
    };

    void syncSnapshot();
    const timer = setInterval(() => {
      void syncSnapshot();
    }, 2000);

    return () => clearInterval(timer);
  }, [isTracking]);

  const ensureLocationAccess = async (): Promise<boolean> => {
    if (Platform.OS === "web") {
      Alert.alert(
        "Use Android or iOS app",
        "Background ride tracking works on mobile builds, not in web browser mode.",
      );
      return false;
    }

    const servicesEnabled = await Location.hasServicesEnabledAsync();
    if (!servicesEnabled) {
      Alert.alert(
        "Enable location services",
        "Turn on device location services to start ride tracking.",
      );
      return false;
    }

    let permission = await Location.getForegroundPermissionsAsync();
    if (permission.status !== "granted") {
      permission = await Location.requestForegroundPermissionsAsync();
    }
    if (permission.status !== "granted") {
      if (!permission.canAskAgain) {
        promptOpenSettings(
          "Location permission is blocked. Enable it in device settings to track rides.",
        );
      } else {
        Alert.alert(
          "Permission required",
          "Location access is required to auto-measure ride distance.",
        );
      }
      return false;
    }

    if (Platform.OS === "android") {
      try {
        await Location.enableNetworkProviderAsync();
      } catch {
        // User may dismiss the high-accuracy prompt; GPS can still continue.
      }
    }

    return true;
  };

  const ensureBackgroundLocationAccess = async (): Promise<boolean> => {
    let permission = await Location.getBackgroundPermissionsAsync();
    if (permission.status !== "granted") {
      permission = await Location.requestBackgroundPermissionsAsync();
    }

    if (permission.status !== "granted") {
      if (!permission.canAskAgain) {
        promptOpenSettings(
          "Background location permission is blocked. Enable it in settings for ride tracking while minimized.",
        );
      } else {
        Alert.alert(
          "Background permission required",
          "Allow background location so distance keeps tracking when the app is minimized.",
        );
      }
      return false;
    }

    return true;
  };

  const startRideTracking = async () => {
    if (isTracking || isResolvingGoogle) return;

    try {
      const hasForegroundAccess = await ensureLocationAccess();
      if (!hasForegroundAccess) {
        return;
      }
      const hasBackgroundAccess = await ensureBackgroundLocationAccess();
      if (!hasBackgroundAccess) {
        return;
      }

      setTrackerNotice(null);
      setDistance("0.00");
      setTrackedDistanceKm(0);
      setGpsSamples(0);
      setDistanceSource("gps");
      setDate(new Date().toISOString().slice(0, 10));

      const startedAtIso = new Date().toISOString();
      await resetRideTrackerSnapshot(startedAtIso);
      await startBackgroundRideTracker();

      setRideStartedAt(new Date(startedAtIso).toLocaleTimeString());
      setIsTracking(true);
      setTrackerNotice(
        "Ride started. Tracking will continue if you minimize the app.",
      );
    } catch (error) {
      setIsTracking(false);
      const message =
        error instanceof Error && error.message.includes("expo-task-manager")
          ? "Background tracker dependency missing. Run `npx expo install expo-task-manager`."
          : "Could not start tracking. Check location permissions and try again.";
      setTrackerNotice(message);
    }
  };

  const promptStartRide = () => {
    Alert.alert(
      "Start ride tracking?",
      "The app will begin GPS distance collection until you finish the ride.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Start ride",
          onPress: () => {
            void startRideTracking();
          },
        },
      ],
    );
  };

  const stopRideTracking = async () => {
    if (!isTracking) return;

    await stopBackgroundRideTracker();
    setIsTracking(false);

    const snapshot = await loadRideTrackerSnapshot();
    setTrackedDistanceKm(snapshot.distanceKm);
    setGpsSamples(snapshot.samples);
    setDistance(snapshot.distanceKm.toFixed(2));
    const finalizedPoints = snapshot.points;

    if (!hasGoogleMapsKey) {
      setDistanceSource("gps");
      setTrackerNotice(
        "Ride stopped. Google Maps API key missing, so GPS distance was retained.",
      );
      return;
    }
    if (finalizedPoints.length < 2) {
      setDistanceSource("gps");
      setTrackerNotice(
        "Ride stopped. Not enough GPS points for Google Maps distance lookup.",
      );
      return;
    }

    setIsResolvingGoogle(true);
    const googleDistanceKm = await getGoogleMapsRouteDistanceKm(
      finalizedPoints,
      googleMapsApiKey,
    );
    setIsResolvingGoogle(false);

    if (googleDistanceKm && Number.isFinite(googleDistanceKm) && googleDistanceKm > 0) {
      setTrackedDistanceKm(googleDistanceKm);
      setDistance(googleDistanceKm.toFixed(2));
      setDistanceSource("google_maps");
      setTrackerNotice("Ride stopped. Distance reconciled with Google Maps Directions API.");
      return;
    }

    setDistanceSource("gps");
    setTrackerNotice(
      "Ride stopped. Google Maps lookup failed, so GPS distance was retained.",
    );
  };

  const promptStopRide = () => {
    Alert.alert("Finish ride?", "Stop tracking and finalize the measured distance.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Finish ride",
        onPress: () => {
          void stopRideTracking();
        },
      },
    ]);
  };

  const handleDistanceChange = (value: string) => {
    setDistance(value);
    if (!isTracking && !isResolvingGoogle) {
      setDistanceSource("manual");
    }
  };

  const preview = useMemo(() => {
    const parsedDistance = parseFloat(distance);
    const parsedWh = parseFloat(whPerKm);
    if (!Number.isFinite(parsedDistance) || !Number.isFinite(parsedWh)) {
      return null;
    }
    return enrichTrip(
      {
        id: "preview",
        date,
        distanceKm: parsedDistance,
        mode,
        whPerKm: parsedWh,
        note,
      },
      factors,
    );
  }, [date, distance, factors, mode, note, whPerKm]);

  const handleSubmit = () => {
    if (isTracking || isResolvingGoogle) {
      Alert.alert("Ride active", "Finish the ride before saving this trip.");
      return;
    }

    const parsedDistance = parseFloat(distance);
    const parsedWh = parseFloat(whPerKm);
    if (!Number.isFinite(parsedDistance) || !Number.isFinite(parsedWh)) {
      Alert.alert("Missing data", "Enter distance and Wh/km to calculate savings.");
      return;
    }
    onAddTrip({
      date,
      distanceKm: parsedDistance,
      mode,
      whPerKm: parsedWh,
      note,
    });
    setDistance("");
    setWhPerKm("");
    setNote("");
    setTrackedDistanceKm(0);
    setGpsSamples(0);
    setDistanceSource("manual");
    setTrackerNotice(null);
    setRideStartedAt(null);
    void resetRideTrackerSnapshot();
  };

  const rideStatus = isResolvingGoogle
    ? "Resolving route with Google Maps..."
    : isTracking
      ? "Tracking in foreground/background"
      : "Idle";
  const distanceSourceLabel =
    distanceSource === "google_maps"
      ? "Google Maps API"
      : distanceSource === "gps"
        ? "GPS tracking"
        : "Manual entry";

  return (
    <ScrollView contentContainerStyle={styles.scrollPad} keyboardShouldPersistTaps="handled">
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Ride tracker</Text>
          <Text style={styles.cardSubtitle}>Prompt, start, and stop trip measurement from live location</Text>
        </View>
        <View style={styles.rideStatsRow}>
          <View style={styles.rideStatCard}>
            <Text style={styles.rideStatLabel}>Distance</Text>
            <Text style={styles.rideStatValue}>{formatNumber(trackedDistanceKm, 2)} km</Text>
          </View>
          <View style={styles.rideStatCard}>
            <Text style={styles.rideStatLabel}>Samples</Text>
            <Text style={styles.rideStatValue}>{gpsSamples}</Text>
          </View>
          <View style={styles.rideStatCard}>
            <Text style={styles.rideStatLabel}>Source</Text>
            <Text style={styles.rideStatValue}>{distanceSourceLabel}</Text>
          </View>
        </View>
        <Text style={styles.rideStatusText}>Status: {rideStatus}</Text>
        {rideStartedAt && <Text style={styles.rideMetaText}>Started at: {rideStartedAt}</Text>}
        {trackerNotice && <Text style={styles.rideMetaText}>{trackerNotice}</Text>}
        {!hasGoogleMapsKey && (isTracking || trackedDistanceKm > 0) && (
          <Text style={styles.rideWarningText}>
            Set `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` in your `.env` file to enable Google Maps distance reconciliation.
          </Text>
        )}
        <View style={styles.rideActionsRow}>
          <TouchableOpacity
            style={[styles.rideActionButton, (isTracking || isResolvingGoogle) && styles.rideActionButtonDisabled]}
            disabled={isTracking || isResolvingGoogle}
            onPress={promptStartRide}
          >
            <Ionicons name="play" size={16} color={palette.ink} style={{ marginRight: 6 }} />
            <Text style={styles.rideActionButtonText}>Start ride</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.rideActionButton,
              styles.rideStopButton,
              (!isTracking || isResolvingGoogle) && styles.rideActionButtonDisabled,
            ]}
            disabled={!isTracking || isResolvingGoogle}
            onPress={promptStopRide}
          >
            <Ionicons name="stop" size={16} color={palette.text} style={{ marginRight: 6 }} />
            <Text style={styles.rideStopButtonText}>Finish ride</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Trip details</Text>
        <Text style={styles.cardSubtitle}>Enter the raw data captured during the ride</Text>

        <View style={styles.fieldRow}>
          <Field label="Date (YYYY-MM-DD)">
            <TextInput
              value={date}
              onChangeText={setDate}
              placeholder="2025-12-05"
              placeholderTextColor={palette.muted}
              style={styles.input}
            />
          </Field>
          <Field label="Distance (km)">
            <TextInput
              value={distance}
              onChangeText={handleDistanceChange}
              keyboardType="decimal-pad"
              placeholder="18.0"
              placeholderTextColor={palette.muted}
              style={[styles.input, (isTracking || isResolvingGoogle) && styles.inputDisabled]}
              editable={!isTracking && !isResolvingGoogle}
            />
          </Field>
        </View>

        <View style={styles.fieldRow}>
          <Field label="Wh per km">
            <TextInput
              value={whPerKm}
              onChangeText={setWhPerKm}
              keyboardType="decimal-pad"
              placeholder="40"
              placeholderTextColor={palette.muted}
              style={styles.input}
            />
          </Field>
          <Field label="Mode">
            <ModeSelector selected={mode} onSelect={setMode} />
          </Field>
        </View>

        <Field label="Notes (optional)">
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Eg. Campus loop, rider initials, anomalies"
            placeholderTextColor={palette.muted}
            style={[styles.input, styles.textArea]}
            multiline
          />
        </Field>

        <TouchableOpacity
          style={[styles.primaryButton, (isTracking || isResolvingGoogle) && styles.primaryButtonDisabled]}
          onPress={handleSubmit}
          disabled={isTracking || isResolvingGoogle}
        >
          <Ionicons name="save" size={18} color={palette.ink} style={{ marginRight: 6 }} />
          <Text style={styles.primaryButtonText}>Save trip and compute</Text>
        </TouchableOpacity>
      </View>

      {preview && (
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Preview</Text>
            <Text style={styles.cardSubtitle}>Calculation based on your inputs</Text>
          </View>
          <View style={styles.previewRow}>
            <PreviewItem label="kWh used" value={`${formatNumber(preview.kwhUsed, 2)} kWh`} icon="flash" />
            <PreviewItem
              label="EV emissions"
              value={`${formatNumber(preview.co2EvG / 1000, 2)} kg`}
              icon="cloud"
            />
            <PreviewItem
              label="Baseline avoided"
              value={`${formatNumber(preview.co2SavedG / 1000, 2)} kg`}
              icon="leaf"
            />
          </View>
          <View style={styles.previewFootnote}>
            <Ionicons name="bulb" size={16} color={palette.primary} style={{ marginRight: 6 }} />
            <Text style={styles.previewNote}>
              Calculation uses {mode} factor ({getEmissionFactor(mode, factors)} g/kWh) and baseline {BASELINE_PETROL_G_PER_KM} g/km.
            </Text>
          </View>
        </View>
      )}
    </ScrollView>
  );
}

function TripHistoryScreen({ trips }: { trips: TripWithCalcs[] }) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  return (
    <ScrollView contentContainerStyle={styles.scrollPad}>
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Trip history</Text>
          <Text style={styles.cardSubtitle}>Tap a trip to inspect MRV math</Text>
        </View>
        {trips.map((trip) => {
          const expanded = expandedId === trip.id;
          return (
            <TouchableOpacity
              key={trip.id}
              style={[styles.tripRow, expanded && styles.tripRowExpanded]}
              onPress={() => setExpandedId(expanded ? null : trip.id)}
            >
              <View style={styles.tripRowLeft}>
                <View style={[styles.modeDot, modeStyles[trip.mode]]} />
                <View>
                  <Text style={styles.tripTitle}>
                    {trip.date} • {trip.distanceKm.toFixed(1)} km
                  </Text>
                  <Text style={styles.tripSubtitle}>
                    {trip.mode.toUpperCase()} • {trip.whPerKm} Wh/km • {trip.note || "No notes"}
                  </Text>
                </View>
              </View>
              <View style={styles.tripRight}>
                <Text style={styles.tripSaved}>{formatNumber(trip.co2SavedG / 1000, 2)} kg</Text>
                <Ionicons
                  name={expanded ? "chevron-up" : "chevron-down"}
                  size={16}
                  color={palette.muted}
                />
              </View>
              {expanded && (
                <View style={styles.tripDetails}>
                  <DetailRow label="kWh used" value={`${formatNumber(trip.kwhUsed, 2)} kWh`} />
                  <DetailRow label="EV emissions" value={`${formatNumber(trip.co2EvG / 1000, 2)} kg`} />
                  <DetailRow label="Petrol baseline" value={`${formatNumber(trip.co2BaselineG / 1000, 2)} kg`} />
                  <DetailRow label="Carbon saved" value={`${formatNumber(trip.co2SavedG / 1000, 2)} kg`} />
                </View>
              )}
            </TouchableOpacity>
          );
        })}
      </View>
    </ScrollView>
  );
}

function EmissionFactorsScreen({ factors }: { factors: EmissionFactors }) {
  return (
    <ScrollView contentContainerStyle={styles.scrollPad}>
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Emission factor set</Text>
          <Text style={styles.cardSubtitle}>Science-backed factors used for MRV runs</Text>
        </View>
        <View style={styles.factorGrid}>
          <FactorCard label="Grid" value={`${factors.gridGPerKwh} g/kWh`} icon="flash" color={palette.blue} />
          <FactorCard label="Solar" value={`${factors.solarGPerKwh} g/kWh`} icon="sunny" color={palette.primary} />
          <FactorCard label="Hybrid" value={`${factors.hybridGPerKwh} g/kWh`} icon="water" color={palette.amber} />
        </View>
        <View style={styles.factorMeta}>
          <Ionicons name="pricetag" size={16} color={palette.muted} />
          <Text style={styles.factorMetaText}>Version {factors.versionLabel}</Text>
          <Ionicons name="time" size={16} color={palette.muted} style={{ marginLeft: 12 }} />
          <Text style={styles.factorMetaText}>Updated {factors.dateAdded}</Text>
        </View>
        <View style={styles.tipBox}>
          <Ionicons name="bulb" size={18} color={palette.primary} style={{ marginRight: 8 }} />
          <Text style={styles.tipText}>
            Swap factors by updating Firestore collection `emission_factors`. Surface the newest version label here to keep auditors aligned.
          </Text>
        </View>
      </View>
    </ScrollView>
  );
}

function MetricCard({
  icon,
  title,
  value,
  subtitle,
  accent,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  value: string;
  subtitle: string;
  accent: string;
}) {
  return (
    <View style={styles.metricCard}>
      <View style={[styles.iconCircle, { backgroundColor: accent }]}>
        <Ionicons name={icon} size={18} color={palette.ink} />
      </View>
      <Text style={styles.metricValue}>{value}</Text>
      <Text style={styles.metricTitle}>{title}</Text>
      <Text style={styles.metricSubtitle}>{subtitle}</Text>
    </View>
  );
}

function HeroStat({ label, value }: { label: string; value: string }) {
  return (
    <View>
      <Text style={styles.heroStatLabel}>{label}</Text>
      <Text style={styles.heroStatValue}>{value}</Text>
    </View>
  );
}

function MetaPill({ icon, label }: { icon: keyof typeof Ionicons.glyphMap; label: string }) {
  return (
    <View style={styles.metaPill}>
      <Ionicons name={icon} size={14} color={palette.primary} style={{ marginRight: 6 }} />
      <Text style={styles.metaPillText}>{label}</Text>
    </View>
  );
}

function ModeSelector({ selected, onSelect }: { selected: Mode; onSelect: (mode: Mode) => void }) {
  return (
    <View style={styles.modeRow}>
      {(["grid", "solar", "hybrid"] as Mode[]).map((mode) => {
        const active = selected === mode;
        return (
          <TouchableOpacity
            key={mode}
            style={[styles.modeChip, active && styles.modeChipActive]}
            onPress={() => onSelect(mode)}
          >
            <Ionicons
              name={mode === "solar" ? "sunny" : mode === "hybrid" ? "water" : "flash"}
              size={14}
              color={active ? palette.ink : palette.muted}
              style={{ marginRight: 6 }}
            />
            <Text style={[styles.modeText, active && styles.modeTextActive]}>{mode.toUpperCase()}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {children}
    </View>
  );
}

function PreviewItem({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon: keyof typeof Ionicons.glyphMap;
}) {
  return (
    <View style={styles.previewItem}>
      <View style={styles.previewIconCircle}>
        <Ionicons name={icon} size={16} color={palette.ink} />
      </View>
      <Text style={styles.previewValue}>{value}</Text>
      <Text style={styles.previewLabel}>{label}</Text>
    </View>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  );
}

function FactorCard({
  label,
  value,
  icon,
  color,
}: {
  label: string;
  value: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
}) {
  return (
    <View style={[styles.factorCard, { borderColor: color }]}>
      <View style={[styles.iconCircle, { backgroundColor: color }]}>
        <Ionicons name={icon} size={18} color={palette.ink} />
      </View>
      <Text style={styles.factorValue}>{value}</Text>
      <Text style={styles.factorLabel}>{label}</Text>
    </View>
  );
}

function AuditBlock({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: string;
  hint: string;
  icon: keyof typeof Ionicons.glyphMap;
}) {
  return (
    <View style={styles.auditBlock}>
      <View style={styles.auditIconCircle}>
        <Ionicons name={icon} size={16} color={palette.ink} />
      </View>
      <Text style={styles.auditValue}>{value}</Text>
      <Text style={styles.auditLabel}>{label}</Text>
      <Text style={styles.auditHint}>{hint}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: palette.background,
  },
  appBg: {
    flex: 1,
    backgroundColor: palette.background,
    paddingHorizontal: 16,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: 8,
    paddingBottom: 12,
  },
  brand: {
    color: palette.text,
    fontSize: 18,
    fontWeight: "700",
  },
  subtitle: {
    color: palette.muted,
    marginTop: 4,
  },
  versionPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: palette.surface,
    borderRadius: 24,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: palette.border,
  },
  versionText: {
    color: palette.text,
    marginLeft: 6,
    fontWeight: "600",
  },
  navBar: {
    flexDirection: "row",
    backgroundColor: palette.surface,
    borderRadius: 16,
    padding: 10,
    borderWidth: 1,
    borderColor: palette.border,
    marginBottom: 12,
    gap: 6,
  },
  navItem: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 8,
    borderRadius: 12,
  },
  navItemActive: {
    backgroundColor: palette.primary,
  },
  navIcon: {
    marginBottom: 2,
  },
  navLabel: {
    color: palette.muted,
    fontSize: 12,
    fontWeight: "600",
  },
  navLabelActive: {
    color: palette.ink,
  },
  screenBody: {
    flex: 1,
  },
  scrollPad: {
    paddingBottom: 48,
  },
  heroCard: {
    flexDirection: "row",
    backgroundColor: palette.surfaceAlt,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: palette.border,
    marginBottom: 12,
    overflow: "hidden",
  },
  heroLeft: {
    flex: 1.2,
    gap: 8,
  },
  heroRight: {
    flex: 0.8,
    alignItems: "flex-end",
    justifyContent: "center",
  },
  heroLabel: {
    color: palette.primary,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  heroTitle: {
    color: palette.text,
    fontSize: 20,
    fontWeight: "800",
    lineHeight: 26,
  },
  heroMetaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  heroStatsRow: {
    flexDirection: "row",
    marginTop: 8,
    gap: 16,
  },
  heroStatLabel: {
    color: palette.muted,
    fontSize: 12,
  },
  heroStatValue: {
    color: palette.text,
    fontSize: 18,
    fontWeight: "700",
  },
  heroBubbleLarge: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: "rgba(83, 233, 198, 0.15)",
    position: "absolute",
    top: 8,
    right: 12,
  },
  heroBubbleSmall: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: "rgba(115, 164, 255, 0.18)",
    position: "absolute",
    bottom: 12,
    right: 32,
  },
  heroBadge: {
    color: palette.text,
    fontWeight: "700",
  },
  heroDate: {
    color: palette.muted,
    marginTop: 4,
  },
  metaPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: palette.surface,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
  },
  metaPillText: {
    color: palette.text,
    fontSize: 12,
    fontWeight: "600",
  },
  metricRow: {
    flexDirection: "row",
    gap: 12,
    marginBottom: 12,
  },
  metricCard: {
    flex: 1,
    backgroundColor: palette.surface,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: palette.border,
  },
  iconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  metricValue: {
    color: palette.text,
    fontSize: 18,
    fontWeight: "800",
  },
  metricTitle: {
    color: palette.text,
    fontWeight: "700",
    marginTop: 2,
  },
  metricSubtitle: {
    color: palette.muted,
    marginTop: 4,
  },
  card: {
    backgroundColor: palette.surface,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: palette.border,
    marginBottom: 12,
  },
  cardHeader: {
    marginBottom: 10,
  },
  cardTitle: {
    color: palette.text,
    fontSize: 16,
    fontWeight: "800",
  },
  cardSubtitle: {
    color: palette.muted,
    marginTop: 4,
  },
  rideStatsRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 2,
  },
  rideStatCard: {
    flex: 1,
    backgroundColor: palette.surfaceAlt,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 12,
    padding: 10,
  },
  rideStatLabel: {
    color: palette.muted,
    fontSize: 12,
    fontWeight: "700",
  },
  rideStatValue: {
    color: palette.text,
    fontSize: 14,
    fontWeight: "700",
    marginTop: 6,
  },
  rideStatusText: {
    color: palette.primary,
    marginTop: 10,
    fontWeight: "700",
  },
  rideMetaText: {
    color: palette.muted,
    marginTop: 4,
  },
  rideWarningText: {
    color: palette.amber,
    marginTop: 8,
    lineHeight: 18,
  },
  rideActionsRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 12,
  },
  rideActionButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: palette.primary,
  },
  rideActionButtonDisabled: {
    opacity: 0.4,
  },
  rideActionButtonText: {
    color: palette.ink,
    fontWeight: "800",
  },
  rideStopButton: {
    backgroundColor: palette.surfaceAlt,
    borderWidth: 1,
    borderColor: palette.border,
  },
  rideStopButtonText: {
    color: palette.text,
    fontWeight: "800",
  },
  trendRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 8,
    gap: 12,
  },
  trendItem: {
    alignItems: "center",
    flex: 1,
  },
  trendBar: {
    width: "80%",
    borderRadius: 10,
    backgroundColor: palette.surfaceAlt,
    justifyContent: "flex-end",
    borderWidth: 1,
    borderColor: palette.border,
    overflow: "hidden",
  },
  trendBarFill: {
    width: "100%",
    borderRadius: 10,
    height: "70%",
  },
  trendLabel: {
    color: palette.muted,
    fontSize: 12,
    marginTop: 6,
  },
  trendValue: {
    color: palette.text,
    fontWeight: "700",
    fontSize: 13,
  },
  auditRow: {
    flexDirection: "row",
    gap: 10,
  },
  auditBlock: {
    flex: 1,
    backgroundColor: palette.surfaceAlt,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: palette.border,
  },
  auditIconCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.primary,
    marginBottom: 8,
  },
  auditValue: {
    color: palette.text,
    fontWeight: "700",
  },
  auditLabel: {
    color: palette.muted,
    marginTop: 4,
  },
  auditHint: {
    color: palette.muted,
    fontSize: 12,
    marginTop: 2,
  },
  fieldRow: {
    flexDirection: "row",
    gap: 10,
  },
  field: {
    flex: 1,
    marginTop: 12,
  },
  fieldLabel: {
    color: palette.muted,
    marginBottom: 6,
    fontWeight: "700",
    fontSize: 13,
  },
  input: {
    backgroundColor: palette.surfaceAlt,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: palette.text,
    fontWeight: "600",
  },
  inputDisabled: {
    opacity: 0.55,
  },
  textArea: {
    height: 90,
    textAlignVertical: "top",
  },
  modeRow: {
    flexDirection: "row",
    gap: 8,
  },
  modeChip: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.surfaceAlt,
    borderRadius: 10,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: palette.border,
  },
  modeChipActive: {
    backgroundColor: palette.primary,
    borderColor: palette.primary,
  },
  modeText: {
    color: palette.muted,
    fontWeight: "700",
  },
  modeTextActive: {
    color: palette.ink,
  },
  primaryButton: {
    marginTop: 16,
    backgroundColor: palette.primary,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
  },
  primaryButtonText: {
    color: palette.ink,
    fontWeight: "800",
    fontSize: 15,
  },
  primaryButtonDisabled: {
    opacity: 0.5,
  },
  previewRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 10,
  },
  previewItem: {
    flex: 1,
    backgroundColor: palette.surfaceAlt,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: palette.border,
  },
  previewIconCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: palette.primary,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  previewValue: {
    color: palette.text,
    fontWeight: "700",
  },
  previewLabel: {
    color: palette.muted,
    marginTop: 4,
  },
  previewFootnote: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginTop: 12,
  },
  previewNote: {
    color: palette.muted,
    flex: 1,
    lineHeight: 18,
  },
  tripRow: {
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderColor: palette.border,
  },
  tripRowExpanded: {
    backgroundColor: palette.surfaceAlt,
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  tripRowLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  modeDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  tripTitle: {
    color: palette.text,
    fontWeight: "700",
  },
  tripSubtitle: {
    color: palette.muted,
    marginTop: 2,
  },
  tripRight: {
    position: "absolute",
    right: 0,
    top: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  tripSaved: {
    color: palette.primary,
    fontWeight: "700",
  },
  tripDetails: {
    marginTop: 10,
  },
  detailRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  detailLabel: {
    color: palette.muted,
  },
  detailValue: {
    color: palette.text,
    fontWeight: "700",
  },
  factorGrid: {
    flexDirection: "row",
    gap: 10,
  },
  factorCard: {
    flex: 1,
    backgroundColor: palette.surfaceAlt,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1.5,
  },
  factorValue: {
    color: palette.text,
    fontWeight: "800",
    fontSize: 16,
    marginTop: 8,
  },
  factorLabel: {
    color: palette.muted,
    marginTop: 4,
  },
  factorMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 12,
  },
  factorMetaText: {
    color: palette.muted,
    fontWeight: "700",
  },
  tipBox: {
    marginTop: 14,
    flexDirection: "row",
    backgroundColor: palette.surfaceAlt,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: palette.border,
  },
  tipText: {
    color: palette.text,
    flex: 1,
    lineHeight: 18,
  },
});
