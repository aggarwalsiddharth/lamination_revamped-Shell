import { MaterialIcons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  Link,
  Stack,
  useFocusEffect,
  useLocalSearchParams,
  useRouter,
} from "expo-router";
import React, { useCallback, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { supabase } from "../lib/supabase";

// --- Types ---
type ProductionLog = {
  id: number;
  created_at: string;
  pi_number: string;
  party_name: string | null;
  board_category: string;
  thickness: number;
  size: string;
  finish: string;
  paper1_code: string;
  paper2_code: string;
  A_grade: number;
  A2_grade: number;
  C_grade: number;
  BLISTER_grade: number;
  total: number;
};

// --- Constants ---
const CACHE_DURATION = 10 * 60 * 1000; // 10 minutes

// --- Helper: Determine Shift & Date (Corrected for Midnight transition and Local Time) ---
const getShiftDetails = async () => {
  const now = new Date();
  const currentHour = now.getHours();

  // 1. Determine Automatic Shift
  let shift = currentHour >= 8 && currentHour < 20 ? "Day" : "Night";

  // 2. Check for Manual Shift Override from Dashboard
  const manualShift = await AsyncStorage.getItem("@global_shift");
  if (manualShift) {
    shift = manualShift;
  }

  // 3. Determine Production Date (Business Date)
  // The production date should NOT change until the next Day shift starts (8 AM).
  // Therefore, hours 00:00 to 07:59 always belong to the previous calendar day's cycle.
  let productionDate = new Date(now);
  if (currentHour < 8) {
    productionDate.setDate(now.getDate() - 1);
  }

  // 4. Format as YYYY-MM-DD using local time (Safe from UTC flips)
  const year = productionDate.getFullYear();
  const month = String(productionDate.getMonth() + 1).padStart(2, "0");
  const day = String(productionDate.getDate()).padStart(2, "0");
  const dateStr = `${year}-${month}-${day}`;

  return { shift, dateStr };
};

export default function PressLogScreen() {
  const { pressNumber } = useLocalSearchParams();
  const router = useRouter();
  const [logs, setLogs] = useState<ProductionLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [currentShiftInfo, setCurrentShiftInfo] = useState({
    shift: "",
    dateStr: "",
  });

  const fetchLogs = useCallback(
    async (forceRefresh = false) => {
      try {
        const { shift, dateStr } = await getShiftDetails();
        setCurrentShiftInfo({ shift, dateStr });

        const pNum = Array.isArray(pressNumber) ? pressNumber[0] : pressNumber;
        if (!pNum) return;

        const cacheKey = `@production_logs_${pNum}`;
        const cacheTsKey = `@production_logs_ts_${pNum}`;

        if (!forceRefresh) {
          const cachedTs = await AsyncStorage.getItem(cacheTsKey);
          const now = new Date().getTime();

          if (cachedTs && now - parseInt(cachedTs, 10) < CACHE_DURATION) {
            const cachedData = await AsyncStorage.getItem(cacheKey);
            if (cachedData) {
              setLogs(JSON.parse(cachedData));
              setLoading(false);
              return;
            }
          }
        }

        const { data, error } = await supabase
          .from("production_data")
          .select("*")
          .eq("press_number", pNum)
          .eq("production_date", dateStr)
          .eq("shift", shift)
          .order("created_at", { ascending: false });

        if (error) throw error;

        if (data) {
          setLogs(data as ProductionLog[]);
          await AsyncStorage.setItem(cacheKey, JSON.stringify(data));
          await AsyncStorage.setItem(
            cacheTsKey,
            new Date().getTime().toString()
          );
        }
      } catch (error) {
        console.error("Error fetching logs:", error);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [pressNumber]
  );

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      fetchLogs(true);
    }, [fetchLogs])
  );

  const onRefresh = () => {
    setRefreshing(true);
    fetchLogs(true);
  };

  const handleEdit = (item: ProductionLog) => {
    router.push({
      pathname: "/press-form",
      params: {
        pressNumber: pressNumber,
        entryId: item.id.toString(),
      },
    });
  };

  const renderItem = ({ item }: { item: ProductionLog }) => (
    <TouchableOpacity style={styles.entryRow} onPress={() => handleEdit(item)}>
      <View style={styles.leftColumn}>
        <View style={styles.rowHeader}>
          <Text style={styles.designText}>
            {item.paper1_code || "None"} / {item.paper2_code || "None"}
          </Text>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{item.finish}</Text>
          </View>
        </View>

        <View style={styles.paperRow}>
          <Text style={[styles.paperText, { marginLeft: 0 }]}>
            {item.board_category} {item.thickness}mm ({item.size})
          </Text>
        </View>

        <View style={styles.rowFooter}>
          <Text style={styles.piText} numberOfLines={1}>
            <Text style={{ fontWeight: "bold" }}>PI: {item.pi_number}</Text>
            {item.party_name ? ` • ${item.party_name}` : ""}
          </Text>

          {/* Small font for C and Blister */}
          <View style={styles.smallGradesContainer}>
            {item.C_grade > 0 && (
              <Text style={styles.smallGradeText}>C: {item.C_grade}</Text>
            )}
            {item.BLISTER_grade > 0 && (
              <Text style={styles.smallGradeText}>
                {" "}
                BL: {item.BLISTER_grade}
              </Text>
            )}
          </View>
        </View>
      </View>

      <View style={styles.rightColumn}>
        <View style={styles.qtyHighlight}>
          <Text style={styles.qtyHighlightLabel}>A Grade</Text>
          <Text style={styles.qtyHighlightValue}>{item.A_grade}</Text>
        </View>
        {item.A2_grade > 0 && (
          <Text style={styles.qtySecText}>A2: {item.A2_grade}</Text>
        )}
      </View>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={styles.container}>
      <Stack.Screen options={{ title: `Press ${pressNumber} Log` }} />

      <View style={styles.headerInfo}>
        <Text style={styles.headerTitle}>
          {currentShiftInfo.dateStr} | Shift: {currentShiftInfo.shift}
        </Text>
        <Text style={styles.headerSubtitle}>Total Entries: {logs.length}</Text>
      </View>

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#1B98E0" />
        </View>
      ) : (
        <FlatList
          data={logs}
          renderItem={renderItem}
          keyExtractor={(item) => item.id.toString()}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
          }
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Text style={styles.emptyText}>
                No production entries yet for this shift.
              </Text>
            </View>
          }
        />
      )}

      <Link
        href={{
          pathname: "/press-form",
          params: { pressNumber: pressNumber },
        }}
        asChild
      >
        <TouchableOpacity style={styles.fab}>
          <MaterialIcons name="add" size={28} color="white" />
        </TouchableOpacity>
      </Link>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f0f2f5" },
  centered: { flex: 1, justifyContent: "center", alignItems: "center" },
  headerInfo: {
    backgroundColor: "#fff",
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#e0e0e0",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  headerTitle: { fontSize: 14, fontWeight: "bold", color: "#333" },
  headerSubtitle: { fontSize: 14, color: "#666" },
  list: { padding: 10, paddingBottom: 100 },
  entryRow: {
    backgroundColor: "#fff",
    padding: 12,
    borderRadius: 8,
    marginBottom: 10,
    elevation: 2,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 1.5,
    flexDirection: "row",
  },
  leftColumn: { flex: 1, marginRight: 10, justifyContent: "space-between" },
  rightColumn: { justifyContent: "center", alignItems: "center", minWidth: 80 },
  rowHeader: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    marginBottom: 6,
  },
  designText: {
    fontSize: 16,
    fontWeight: "bold",
    color: "#13293D",
    marginRight: 8,
  },
  badge: {
    backgroundColor: "#e3f2fd",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  badgeText: { fontSize: 11, fontWeight: "600", color: "#1565c0" },
  paperRow: { flexDirection: "row", alignItems: "center", marginBottom: 8 },
  paperText: { fontSize: 13, color: "#555", marginLeft: 4 },
  rowFooter: {
    borderTopWidth: 1,
    borderTopColor: "#f0f0f0",
    paddingTop: 6,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  piText: { fontSize: 12, color: "#444", flex: 1 },
  smallGradesContainer: { flexDirection: "row" },
  smallGradeText: { fontSize: 10, color: "#777", marginLeft: 6 },
  qtyHighlight: {
    backgroundColor: "#1B98E0",
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
    minWidth: 70,
  },
  qtyHighlightLabel: {
    fontSize: 10,
    color: "#e0f7fa",
    marginBottom: 2,
    textTransform: "uppercase",
    fontWeight: "bold",
  },
  qtyHighlightValue: { fontSize: 24, fontWeight: "bold", color: "#ffffff" },
  qtySecText: {
    fontSize: 12,
    color: "#ef6c00",
    fontWeight: "bold",
    marginTop: 6,
  },
  fab: {
    position: "absolute",
    right: 20,
    bottom: 20,
    backgroundColor: "#1B98E0",
    width: 60,
    height: 60,
    borderRadius: 30,
    justifyContent: "center",
    alignItems: "center",
    elevation: 6,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
  },
  emptyState: { padding: 40, alignItems: "center" },
  emptyText: { fontSize: 16, color: "#999", textAlign: "center" },
});
