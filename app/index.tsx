import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { supabase } from "../lib/supabase";

type ProductionItem = {
  id: number;
  pi_number: string;
  party_name: string;
  board_category: string;
  thickness: string;
  size: string;
  finish: string;
  grade: string;
  paper1_code: string;
  paper2_code: string;
  quantity: number;
  produced: number;
  pending: number;
};

type OrderGroup = {
  pi_number: string;
  party_name: string;
  items: ProductionItem[];
  total_pending: number;
  bagasse_pending: number;
  non_bagasse_pending: number;
};

type ShiftStats = {
  p1: number;
  p2: number;
  p3: number;
  p4: number;
  total: number;
  dateStr: string;
  shift: string;
  fullDate: string;
};

export default function DashboardScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [orderGroups, setOrderGroups] = useState<OrderGroup[]>([]);
  const [shiftStats, setShiftStats] = useState<ShiftStats>({
    p1: 0,
    p2: 0,
    p3: 0,
    p4: 0,
    total: 0,
    dateStr: "",
    shift: "",
    fullDate: "",
  });
  const [search, setSearch] = useState("");

  const getShiftDetails = async () => {
    const now = new Date();

    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      hour12: false,
    });

    const parts = formatter.formatToParts(now);
    const getPart = (type: string) => parts.find((p) => p.type === type)?.value;

    const istYear = parseInt(getPart("year") || "0");
    const istMonth = parseInt(getPart("month") || "0") - 1;
    const istDay = parseInt(getPart("day") || "0");
    const istHour = parseInt(getPart("hour") || "0");
    const istMinute = parseInt(getPart("minute") || "0");

    const totalMinutes = istHour * 60 + istMinute;
    const crossoverMin = 8 * 60 + 30; // 8:30 AM (510 mins)
    const nightCrossoverMin = 20 * 60 + 30; // 8:30 PM (1230 mins)

    // Shift Logic: 8:30 AM to 8:30 PM is Day shift
    let shift =
      totalMinutes >= crossoverMin && totalMinutes < nightCrossoverMin
        ? "Day"
        : "Night";

    // Override with manual global shift if set in settings
    const manualShift = await AsyncStorage.getItem("@global_shift");
    if (manualShift) shift = manualShift;

    // Production Date Logic: Time between 12:00 AM and 8:30 AM IST belongs to previous calendar day
    let prodDate = new Date(istYear, istMonth, istDay);
    if (totalMinutes < crossoverMin) {
      prodDate.setDate(prodDate.getDate() - 1);
    }

    const year = prodDate.getFullYear();
    const month = String(prodDate.getMonth() + 1).padStart(2, "0");
    const day = String(prodDate.getDate()).padStart(2, "0");
    const fullDate = `${year}-${month}-${day}`;

    const dateStr = prodDate.toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
    });

    return { shift, dateStr, fullDate };
  };

  const toggleManualShift = async () => {
    const currentShift = shiftStats.shift;
    const nextShift = currentShift === "Day" ? "Night" : "Day";
    await AsyncStorage.setItem("@global_shift", nextShift);
    fetchDashboardData();
  };

  const fetchDashboardData = async () => {
    try {
      const { shift, dateStr, fullDate } = await getShiftDetails();

      // Fetch production orders
      const { data: piData, error: piError } = await supabase
        .from("pi_data")
        .select('pi_number, "party_name_&_address"')
        .eq("status", "Production")
        .order("created_at", { ascending: false });

      if (piError) throw piError;

      const piNumbers = piData?.map((p) => p.pi_number) || [];

      // Fetch items and production logs in parallel
      const [itemsRes, logsRes, shiftLogsRes] = await Promise.all([
        supabase
          .from("pi_items")
          .select("*")
          .in("pi_number", piNumbers),
        supabase
          .from("det_production_data_duplicate")
          .select("*")
          .in("pi_number", piNumbers),
        supabase
          .from("det_production_data_duplicate")
          .select("total, press_number")
          .eq("production_date", fullDate)
          .eq("shift", shift),
      ]);

      const items = itemsRes.data || [];
      const logs = logsRes.data || [];
      const shiftLogs = shiftLogsRes.data || [];

      // Calculate shift stats
      if (shiftLogs) {
        const statsObj = shiftLogs.reduce(
          (acc, log) => {
            const qty = log.total || 0;
            if (log.press_number === 1) acc.p1 += qty;
            if (log.press_number === 2) acc.p2 += qty;
            if (log.press_number === 3) acc.p3 += qty;
            if (log.press_number === 4) acc.p4 += qty;
            acc.total += qty;
            return acc;
          },
          { p1: 0, p2: 0, p3: 0, p4: 0, total: 0, dateStr, shift, fullDate }
        );
        setShiftStats(statsObj);
      }

      // Group items by order
      const orderMap = new Map<string, OrderGroup>();

      items.forEach((item) => {
        const piInfo = piData?.find((p) => p.pi_number === item.pi_number);
        const partyName = piInfo?.["party_name_&_address"] || "Unknown";

        // Calculate produced quantity for this specific item
        const produced = logs
          .filter(
            (l) =>
              l.pi_number === item.pi_number &&
              l.board_category === item.board_category &&
              parseFloat(l.thickness) === parseFloat(item.thickness) &&
              l.size === item.size &&
              l.finish === item.finish &&
              l.paper1_code === item.paper1_code &&
              l.paper2_code === item.paper2_code &&
              l.grade !== "C"
          )
          .reduce((sum, curr) => sum + curr.total, 0);

        const pending = Math.max(0, item.quantity - produced);

        // Only include items with pending quantity
        if (pending > 0) {
          const productionItem: ProductionItem = {
            id: item.id,
            pi_number: item.pi_number,
            party_name: partyName,
            board_category: item.board_category,
            thickness: item.thickness,
            size: item.size,
            finish: item.finish,
            grade: item.grade,
            paper1_code: item.paper1_code,
            paper2_code: item.paper2_code,
            quantity: item.quantity,
            produced: produced,
            pending: pending,
          };

          if (!orderMap.has(item.pi_number)) {
            orderMap.set(item.pi_number, {
              pi_number: item.pi_number,
              party_name: partyName,
              items: [],
              total_pending: 0,
              bagasse_pending: 0,
              non_bagasse_pending: 0,
            });
          }

          const order = orderMap.get(item.pi_number)!;
          order.items.push(productionItem);
          order.total_pending += pending;

          if (item.board_category === "BAGASSE") {
            order.bagasse_pending += pending;
          } else {
            order.non_bagasse_pending += pending;
          }
        }
      });

      // Convert map to array and sort
      const groups = Array.from(orderMap.values()).sort((a, b) => {
        // Orders with production get priority
        const aHasProduction = a.items.some((i) => i.produced > 0);
        const bHasProduction = b.items.some((i) => i.produced > 0);

        if (aHasProduction && !bHasProduction) return -1;
        if (!aHasProduction && bHasProduction) return 1;

        return 0;
      });

      setOrderGroups(groups);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      fetchDashboardData();
    }, [])
  );

  const stats = useMemo(() => {
    const bagassePending = orderGroups.reduce(
      (acc, curr) => acc + curr.bagasse_pending,
      0
    );
    const nonBagassePending = orderGroups.reduce(
      (acc, curr) => acc + curr.non_bagasse_pending,
      0
    );
    const totalItems = orderGroups.reduce(
      (acc, curr) => acc + curr.items.length,
      0
    );
    return {
      totalActive: orderGroups.length,
      totalItems,
      bagassePending,
      nonBagassePending,
    };
  }, [orderGroups]);

  const filteredOrderGroups = useMemo(() => {
    const query = search.toLowerCase().trim();
    if (!query) return orderGroups;

    return orderGroups
      .map((group) => {
        const piMatch = group.pi_number.toLowerCase().includes(query);
        const partyMatch = group.party_name.toLowerCase().includes(query);

        if (piMatch || partyMatch) return group;

        // Filter items within the group
        const filteredItems = group.items.filter(
          (item) =>
            item.board_category.toLowerCase().includes(query) ||
            item.finish.toLowerCase().includes(query) ||
            item.size.toLowerCase().includes(query)
        );

        if (filteredItems.length > 0) {
          return {
            ...group,
            items: filteredItems,
          };
        }

        return null;
      })
      .filter((g) => g !== null) as OrderGroup[];
  }, [search, orderGroups]);

  const handleItemPress = (piNumber: string) => {
    const safePiNumber = encodeURIComponent(piNumber);
    router.push(`/production/${safePiNumber}`);
  };

  const navigateToShiftHistory = (pressNum?: number) => {
    router.push({
      pathname: "/history",
      params: {
        date: shiftStats.fullDate,
        shift: shiftStats.shift,
        press: pressNum || undefined,
      },
    });
  };

  if (loading && !refreshing) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#0F172A" />
          <Text style={styles.loadingText}>Loading production queue...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      {/* Header with Shift Stats */}
      <View style={styles.topStatsContainer}>
        <View style={styles.mainStats}>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>PRODUCTION QUEUE</Text>
            <View style={styles.headerMetricsRow}>
              <View style={styles.primaryMetric}>
                <Text style={styles.statValue}>{stats.totalActive}</Text>
                <Text style={styles.statSubLabel}>Orders</Text>
              </View>
              <View style={styles.metricsDivider} />
              <View style={styles.pendingGroup}>
                <View style={styles.pendingMetricItem}>
                  <Text style={styles.pendingMetricValue}>
                    {stats.bagassePending.toLocaleString()}
                  </Text>
                  <Text style={styles.pendingMetricLabel}>Bagasse</Text>
                </View>
                <View style={styles.pendingMetricItem}>
                  <Text style={styles.pendingMetricValue}>
                    {stats.nonBagassePending.toLocaleString()}
                  </Text>
                  <Text style={styles.pendingMetricLabel}>Non-Bagasse</Text>
                </View>
              </View>
            </View>
          </View>

          <View style={styles.shiftSummaryBox}>
            <View style={styles.summaryHeader}>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <Text style={styles.statLabel}>
                  SHIFT SUMMARY •{" "}
                  <Text style={styles.summaryHighlight}>
                    {shiftStats.dateStr.toUpperCase()}{" "}
                    {shiftStats.shift.toUpperCase()}
                  </Text>
                </Text>
                <TouchableOpacity
                  onPress={toggleManualShift}
                  style={styles.shiftToggleBtn}
                >
                  <Ionicons name="swap-horizontal" size={14} color="#fff" />
                </TouchableOpacity>
              </View>
            </View>
            <View style={styles.infographicContainer}>
              {[1, 2, 3, 4].map((num) => (
                <TouchableOpacity
                  key={num}
                  style={styles.infoCol}
                  activeOpacity={0.6}
                  onPress={() => navigateToShiftHistory(num)}
                >
                  <Text style={styles.infoLabel}>P{num}</Text>
                  <Text style={styles.infoValue}>
                    {(shiftStats as any)[`p${num}`]}
                  </Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                style={styles.totalInfoCol}
                activeOpacity={0.6}
                onPress={() => navigateToShiftHistory()}
              >
                <Text style={styles.totalInfoLabel}>SUM</Text>
                <Text style={styles.totalInfoValue}>{shiftStats.total}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>

      <ScrollView
        style={styles.scrollView}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={fetchDashboardData}
            tintColor="#0F172A"
          />
        }
      >
        {/* Search Bar */}
        <View style={styles.searchSection}>
          <View style={styles.sectionHeader}>
            <View style={{ flex: 1 }}>
              <View style={styles.row}>
                <Text style={styles.sectionLabel}>PRODUCTION ITEMS</Text>
                <View style={styles.countBadge}>
                  <Text style={styles.countBadgeText}>{stats.totalItems}</Text>
                </View>
              </View>
              <Text style={styles.sectionSubtext}>
                Select an item to start production
              </Text>
            </View>
            <View style={styles.searchBox}>
              <Ionicons name="search" size={14} color="#94A3B8" />
              <TextInput
                style={styles.searchInput}
                placeholder="Search..."
                value={search}
                onChangeText={setSearch}
                placeholderTextColor="#94A3B8"
              />
            </View>
          </View>
        </View>

        {/* Order Groups with Items */}
        <View style={styles.ordersSection}>
          {filteredOrderGroups.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="checkmark-circle" size={48} color="#10B981" />
              <Text style={styles.emptyStateText}>
                {search ? "No results found" : "All orders completed!"}
              </Text>
            </View>
          ) : (
            filteredOrderGroups.map((order) => (
              <View key={order.pi_number} style={styles.orderCard}>
                {/* Order Header */}
                <View style={styles.orderHeader}>
                  <View style={styles.orderInfo}>
                    <Text style={styles.orderNumber}>{order.pi_number}</Text>
                    <Text style={styles.orderParty} numberOfLines={1}>
                      {order.party_name}
                    </Text>
                  </View>
                  <View style={styles.orderStats}>
                    <View style={styles.orderStatItem}>
                      <Text style={styles.orderStatValue}>
                        {order.total_pending.toLocaleString()}
                      </Text>
                      <Text style={styles.orderStatLabel}>pending</Text>
                    </View>
                  </View>
                </View>

                {/* Items Horizontal Scroll */}
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.itemsList}
                >
                  {order.items.map((item) => (
                    <TouchableOpacity
                      key={item.id}
                      style={styles.itemCard}
                      onPress={() => handleItemPress(item.pi_number)}
                      activeOpacity={0.7}
                    >
                      {/* Category Badge */}
                      <View
                        style={[
                          styles.categoryBadge,
                          item.board_category === "BAGASSE" &&
                            styles.categoryBadgeBagasse,
                        ]}
                      >
                        <Text style={styles.categoryText}>
                          {item.board_category}
                        </Text>
                      </View>

                      {/* Finish Badge */}
                      <View style={styles.finishBadge}>
                        <Text style={styles.finishText}>
                          {item.finish.toUpperCase()}
                        </Text>
                      </View>

                      {/* Specs */}
                      <View style={styles.itemSpecs}>
                        <Text style={styles.specText}>
                          {item.thickness}mm • {item.size}
                        </Text>
                        <Text style={styles.gradeText}>Grade: {item.grade}</Text>
                      </View>

                      {/* Papers */}
                      <View style={styles.paperInfo}>
                        <Ionicons name="document" size={10} color="#64748B" />
                        <Text style={styles.paperText} numberOfLines={1}>
                          {item.paper1_code}
                          {item.paper1_code !== item.paper2_code &&
                            ` / ${item.paper2_code}`}
                        </Text>
                      </View>

                      {/* Pending Quantity */}
                      <View style={styles.itemFooter}>
                        <View style={styles.quantityRow}>
                          <Text style={styles.quantityLabel}>Pending:</Text>
                          <Text style={styles.quantityValue}>
                            {item.pending.toLocaleString()}
                          </Text>
                        </View>
                        {item.produced > 0 && (
                          <View style={styles.producedRow}>
                            <Text style={styles.producedLabel}>Done:</Text>
                            <Text style={styles.producedValue}>
                              {item.produced.toLocaleString()}
                            </Text>
                          </View>
                        )}
                      </View>

                      {/* Selection Indicator */}
                      <View style={styles.selectIndicator}>
                        <Ionicons
                          name="add-circle"
                          size={20}
                          color="#3B82F6"
                        />
                      </View>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            ))
          )}
        </View>
      </ScrollView>

      {/* Menu Button */}
      <TouchableOpacity
        style={styles.menuBtn}
        onPress={() => router.push("/more")}
      >
        <Ionicons name="apps" size={24} color="#fff" />
      </TouchableOpacity>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F8FAFC",
  },
  topStatsContainer: {
    padding: 16,
    backgroundColor: "#0F172A",
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    paddingBottom: 20,
  },
  mainStats: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  statBox: { flex: 0.8 },
  statLabel: {
    color: "#94A3B8",
    fontSize: 8,
    fontWeight: "800",
    letterSpacing: 1,
    marginBottom: 4,
  },
  headerMetricsRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 4,
  },
  primaryMetric: { alignItems: "center", marginRight: 8 },
  statValue: { color: "#FFFFFF", fontSize: 22, fontWeight: "800" },
  statSubLabel: {
    color: "#94A3B8",
    fontSize: 8,
    fontWeight: "700",
    marginTop: -2,
  },
  metricsDivider: {
    width: 1,
    height: 24,
    backgroundColor: "#1E293B",
    marginRight: 10,
  },
  pendingGroup: { gap: 1 },
  pendingMetricItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  pendingMetricValue: {
    color: "#FACC15",
    fontSize: 11,
    fontWeight: "800",
    minWidth: 28,
  },
  pendingMetricLabel: { color: "#94A3B8", fontSize: 7, fontWeight: "600" },
  shiftSummaryBox: {
    flex: 1.2,
    backgroundColor: "rgba(255,255,255,0.03)",
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
  },
  summaryHeader: {
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.05)",
    paddingBottom: 6,
    marginBottom: 8,
  },
  summaryHighlight: { color: "#6366F1" },
  shiftToggleBtn: {
    backgroundColor: "rgba(255,255,255,0.1)",
    padding: 4,
    borderRadius: 6,
  },
  infographicContainer: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  infoCol: { alignItems: "center", paddingHorizontal: 2 },
  infoLabel: {
    color: "#64748B",
    fontSize: 6,
    fontWeight: "800",
    textTransform: "uppercase",
    marginBottom: 2,
  },
  infoValue: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
  totalInfoCol: {
    alignItems: "center",
    backgroundColor: "rgba(16, 185, 129, 0.1)",
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "rgba(16, 185, 129, 0.2)",
  },
  totalInfoLabel: {
    color: "#10B981",
    fontSize: 7,
    fontWeight: "900",
    marginBottom: 1,
  },
  totalInfoValue: { color: "#10B981", fontSize: 15, fontWeight: "900" },
  scrollView: {
    flex: 1,
  },
  searchSection: {
    padding: 12,
  },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: "800",
    color: "#64748B",
    letterSpacing: 1,
  },
  sectionSubtext: {
    fontSize: 10,
    color: "#94A3B8",
    fontWeight: "500",
    marginTop: 2,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
  },
  countBadge: {
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    marginLeft: 8,
  },
  countBadgeText: {
    fontSize: 10,
    fontWeight: "800",
    color: "#64748B",
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 10,
    width: 150,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  searchInput: {
    flex: 1,
    marginLeft: 8,
    fontSize: 13,
    color: "#1E293B",
    fontWeight: "500",
    padding: 0,
  },
  ordersSection: {
    padding: 12,
    paddingTop: 0,
    paddingBottom: 100,
  },
  emptyState: {
    padding: 40,
    alignItems: "center",
    backgroundColor: "#fff",
    borderRadius: 20,
    borderWidth: 2,
    borderColor: "#E2E8F0",
    borderStyle: "dashed",
  },
  emptyStateText: {
    marginTop: 12,
    fontSize: 14,
    fontWeight: "600",
    color: "#64748B",
  },
  orderCard: {
    backgroundColor: "#fff",
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  orderHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
    marginBottom: 10,
  },
  orderInfo: {
    flex: 1,
  },
  orderNumber: {
    fontSize: 15,
    fontWeight: "800",
    color: "#0F172A",
  },
  orderParty: {
    fontSize: 11,
    color: "#64748B",
    fontWeight: "500",
    marginTop: 1,
  },
  orderStats: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  orderStatItem: {
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  orderStatValue: {
    fontSize: 14,
    fontWeight: "800",
    color: "#0F172A",
  },
  orderStatLabel: {
    fontSize: 9,
    fontWeight: "600",
    color: "#94A3B8",
    marginTop: -2,
  },
  itemsList: {
    paddingVertical: 2,
    gap: 10,
  },
  itemCard: {
    width: 160,
    backgroundColor: "#F8FAFC",
    borderRadius: 12,
    padding: 10,
    borderWidth: 1.5,
    borderColor: "#E2E8F0",
  },
  categoryBadge: {
    backgroundColor: "#3B82F6",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    alignSelf: "flex-start",
    marginBottom: 6,
  },
  categoryBadgeBagasse: {
    backgroundColor: "#10B981",
  },
  categoryText: {
    fontSize: 9,
    fontWeight: "800",
    color: "#fff",
  },
  finishBadge: {
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    alignSelf: "flex-start",
    marginBottom: 8,
  },
  finishText: {
    fontSize: 8,
    fontWeight: "800",
    color: "#64748B",
  },
  itemSpecs: {
    marginBottom: 6,
  },
  specText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#0F172A",
    marginBottom: 2,
  },
  gradeText: {
    fontSize: 10,
    color: "#64748B",
    fontWeight: "500",
  },
  paperInfo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 10,
  },
  paperText: {
    fontSize: 9,
    fontWeight: "700",
    color: "#3B82F6",
    flex: 1,
  },
  itemFooter: {
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    paddingTop: 8,
    gap: 4,
  },
  quantityRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  quantityLabel: {
    fontSize: 10,
    fontWeight: "600",
    color: "#94A3B8",
  },
  quantityValue: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0F172A",
  },
  producedRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  producedLabel: {
    fontSize: 10,
    fontWeight: "600",
    color: "#94A3B8",
  },
  producedValue: {
    fontSize: 11,
    fontWeight: "700",
    color: "#10B981",
  },
  selectIndicator: {
    position: "absolute",
    bottom: 8,
    right: 8,
  },
  menuBtn: {
    position: "absolute",
    bottom: 20,
    right: 20,
    width: 56,
    height: 56,
    backgroundColor: "#0F172A",
    borderRadius: 28,
    justifyContent: "center",
    alignItems: "center",
    elevation: 8,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: 12,
  },
  loadingText: {
    color: "#64748B",
    fontSize: 14,
    fontWeight: "600",
  },
});
