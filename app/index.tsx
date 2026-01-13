import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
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

const { width } = Dimensions.get("window");

type OrderSummary = {
  pi_number: string;
  party_name: string | null;
  total_ordered: number;
  total_produced: number;
  last_activity: string | null;
  created_at: string;
  bagasse_pending: number;
  non_bagasse_pending: number;
  isVirtual?: boolean;
  item_attributes: {
    grades: string[];
    finishes: string[];
    categories: string[];
    papers: string[];
  };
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
  const [orders, setOrders] = useState<OrderSummary[]>([]);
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
  const [showFilters, setShowFilters] = useState(false);
  const [activeFilters, setActiveFilters] = useState({
    grade: "",
    finish: "",
    category: "",
    paper: "",
  });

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
      const currentStockPI = `STOCK-${dateStr}-${shift}`;

      const { data: piData, error: piError } = await supabase
        .from("pi_data")
        .select('pi_number, "party_name_&_address", created_at')
        .eq("status", "Production")
        .order("created_at", { ascending: false });

      if (piError) throw piError;

      const realPiNumbers = piData?.map((o) => o.pi_number) || [];
      const allPiToQuery = [...realPiNumbers, currentStockPI];

      const { data: itemData, error: itemError } = await supabase
        .from("pi_items")
        .select(
          "pi_number, quantity, board_category, grade, finish, paper1_code, paper2_code"
        )
        .in("pi_number", realPiNumbers);

      if (itemError) throw itemError;

      const { data: prodData, error: prodError } = await supabase
        .from("det_production_data_duplicate")
        .select(
          "pi_number, total, board_category, created_at, press_number, shift, production_date"
        )
        .in("pi_number", allPiToQuery);

      if (prodError) throw prodError;

      const { data: currentShiftLogs, error: shiftLogsError } = await supabase
        .from("det_production_data_duplicate")
        .select("total, press_number")
        .eq("production_date", fullDate)
        .eq("shift", shift);

      if (!shiftLogsError && currentShiftLogs) {
        const statsObj = currentShiftLogs.reduce(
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

      const summarized: OrderSummary[] = (piData || []).map((pi) => {
        const orderItems =
          itemData?.filter((i) => i.pi_number === pi.pi_number) || [];
        const orderProds =
          prodData?.filter((p) => p.pi_number === pi.pi_number) || [];

        const totalOrdered = orderItems.reduce(
          (acc, curr) => acc + (curr.quantity || 0),
          0
        );
        const totalProduced = orderProds.reduce(
          (acc, curr) => acc + (curr.total || 0),
          0
        );

        const bagasseOrdered = orderItems
          .filter((i) => i.board_category === "BAGASSE")
          .reduce((a, c) => a + (c.quantity || 0), 0);
        const bagasseProduced = orderProds
          .filter((p) => p.board_category === "BAGASSE")
          .reduce((a, c) => a + (c.total || 0), 0);

        const nonBagasseOrdered = orderItems
          .filter((i) => i.board_category !== "BAGASSE")
          .reduce((a, c) => a + (c.quantity || 0), 0);
        const nonBagasseProduced = orderProds
          .filter((p) => p.board_category !== "BAGASSE")
          .reduce((a, c) => a + (c.total || 0), 0);

        const latestProd =
          orderProds.length > 0
            ? orderProds.sort(
                (a, b) =>
                  new Date(b.created_at).getTime() -
                  new Date(a.created_at).getTime()
              )[0].created_at
            : null;

        return {
          pi_number: pi.pi_number,
          party_name: pi["party_name_&_address"],
          total_ordered: totalOrdered,
          total_produced: totalProduced,
          last_activity: latestProd,
          created_at: pi.created_at,
          bagasse_pending: Math.max(0, bagasseOrdered - bagasseProduced),
          non_bagasse_pending: Math.max(
            0,
            nonBagasseOrdered - nonBagasseProduced
          ),
          item_attributes: {
            grades: Array.from(
              new Set(orderItems.map((i) => i.grade).filter(Boolean))
            ),
            finishes: Array.from(
              new Set(orderItems.map((i) => i.finish).filter(Boolean))
            ),
            categories: Array.from(
              new Set(orderItems.map((i) => i.board_category).filter(Boolean))
            ),
            papers: Array.from(
              new Set(
                [
                  ...orderItems.map((i) => i.paper1_code),
                  ...orderItems.map((i) => i.paper2_code),
                ].filter(Boolean)
              )
            ),
          },
        };
      });

      const stockProds =
        prodData?.filter((p) => p.pi_number === currentStockPI) || [];
      const stockTotal = stockProds.reduce(
        (acc, curr) => acc + (curr.total || 0),
        0
      );
      const stockLatest =
        stockProds.length > 0
          ? stockProds.sort(
              (a, b) =>
                new Date(b.created_at).getTime() -
                new Date(a.created_at).getTime()
            )[0].created_at
          : null;

      summarized.unshift({
        pi_number: currentStockPI,
        party_name: "Shift Warehouse Stock",
        total_ordered: 0,
        total_produced: stockTotal,
        last_activity: stockLatest,
        created_at: new Date().toISOString(),
        bagasse_pending: 0,
        non_bagasse_pending: 0,
        isVirtual: true,
        item_attributes: {
          grades: [],
          finishes: [],
          categories: [],
          papers: [],
        },
      });

      summarized.sort((a, b) => {
        if (a.isVirtual) return -1;
        if (b.isVirtual) return 1;
        const getWeight = (o: OrderSummary) => {
          if (o.total_produced > 0 && o.total_produced < o.total_ordered)
            return 0;
          if (o.total_produced === 0) return 1;
          return 2;
        };
        const weightA = getWeight(a);
        const weightB = getWeight(b);
        if (weightA !== weightB) return weightA - weightB;
        return (
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );
      });

      setOrders(summarized);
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
    const activeReal = orders.filter((o) => !o.isVirtual);
    const bagassePending = activeReal.reduce(
      (acc, curr) => acc + curr.bagasse_pending,
      0
    );
    const nonBagassePending = activeReal.reduce(
      (acc, curr) => acc + curr.non_bagasse_pending,
      0
    );
    return {
      totalActive: activeReal.length,
      bagassePending,
      nonBagassePending,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      const matchesSearch =
        o.pi_number.toLowerCase().includes(search.toLowerCase()) ||
        o.party_name?.toLowerCase().includes(search.toLowerCase());
      if (!matchesSearch) return false;
      if (o.isVirtual) return true;
      const matchesGrade =
        !activeFilters.grade ||
        o.item_attributes.grades.includes(activeFilters.grade);
      const matchesFinish =
        !activeFilters.finish ||
        o.item_attributes.finishes.includes(activeFilters.finish);
      const matchesCategory =
        !activeFilters.category ||
        o.item_attributes.categories.includes(activeFilters.category);
      const matchesPaper =
        !activeFilters.paper ||
        o.item_attributes.papers.includes(activeFilters.paper);
      return matchesGrade && matchesFinish && matchesCategory && matchesPaper;
    });
  }, [search, orders, activeFilters]);

  const filterOptions = useMemo(() => {
    const grades = new Set<string>();
    const finishes = new Set<string>();
    const categories = new Set<string>();
    const papers = new Set<string>();
    orders.forEach((o) => {
      o.item_attributes.grades.forEach((v) => grades.add(v));
      o.item_attributes.finishes.forEach((v) => finishes.add(v));
      o.item_attributes.categories.forEach((v) => categories.add(v));
      o.item_attributes.papers.forEach((v) => papers.add(v));
    });
    return {
      grades: Array.from(grades).sort(),
      finishes: Array.from(finishes).sort(),
      categories: Array.from(categories).sort(),
      papers: Array.from(papers).sort(),
    };
  }, [orders]);

  const handleOrderPress = (piNumber: string) => {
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

  const toggleFilter = (type: keyof typeof activeFilters, value: string) => {
    setActiveFilters((prev) => ({
      ...prev,
      [type]: prev[type] === value ? "" : value,
    }));
  };

  const renderFilterSection = (
    label: string,
    type: keyof typeof activeFilters,
    optionsArr: string[]
  ) => (
    <View style={styles.filterSection}>
      <Text style={styles.filterSectionLabel}>{label}</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipScroll}
      >
        {optionsArr.map((opt) => (
          <TouchableOpacity
            key={opt}
            style={[
              styles.chip,
              activeFilters[type] === opt && styles.chipActive,
            ]}
            onPress={() => toggleFilter(type, opt)}
          >
            <Text
              style={[
                styles.chipText,
                activeFilters[type] === opt && styles.chipTextActive,
              ]}
            >
              {opt}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );

  const isAnyFilterActive = Object.values(activeFilters).some((v) => v !== "");

  const renderOrder = ({ item }: { item: OrderSummary }) => {
    const progress =
      item.total_ordered > 0 ? item.total_produced / item.total_ordered : 0;
    const isCompleted = item.total_ordered > 0 && progress >= 1;
    const isOngoing =
      item.total_produced > 0 && !isCompleted && !item.isVirtual;

    return (
      <TouchableOpacity
        style={[
          styles.card,
          item.isVirtual && styles.cardVirtual,
          isOngoing && styles.cardOngoing,
        ]}
        onPress={() => handleOrderPress(item.pi_number)}
        activeOpacity={0.7}
      >
        <View style={styles.cardHeader}>
          <View style={{ flex: 1 }}>
            <View style={styles.piRow}>
              <Text
                style={[styles.piNumber, item.isVirtual && styles.textVirtual]}
              >
                {item.pi_number}
              </Text>
              {item.isVirtual && (
                <View style={styles.stockBadge}>
                  <Text style={styles.stockBadgeText}>CURRENT SHIFT</Text>
                </View>
              )}
              {isOngoing && (
                <View style={styles.ongoingBadge}>
                  <Text style={styles.ongoingBadgeText}>ONGOING</Text>
                </View>
              )}
            </View>
            <Text style={styles.partyName} numberOfLines={1}>
              {item.party_name}
            </Text>
          </View>
          {!item.isVirtual && (
            <View style={styles.progressTextContainer}>
              <Text
                style={[
                  styles.progressPercent,
                  isCompleted && styles.textSuccess,
                  isOngoing && styles.textOngoing,
                ]}
              >
                {Math.round(progress * 100)}%
              </Text>
            </View>
          )}
        </View>

        {!item.isVirtual ? (
          <View style={styles.progressBarBg}>
            <View
              style={[
                styles.progressBarFill,
                { width: `${Math.min(progress * 100, 100)}%` },
                isCompleted && styles.bgSuccess,
                isOngoing && styles.bgOngoing,
              ]}
            />
          </View>
        ) : (
          <View style={styles.virtualInfo}>
            <Ionicons name="information-circle" size={14} color="#6366F1" />
            <Text style={styles.virtualInfoText}>
              Add items produced for stock here
            </Text>
          </View>
        )}

        <View style={styles.cardFooter}>
          <View style={styles.footerStat}>
            <Ionicons name="layers-outline" size={14} color="#64748B" />
            <Text style={styles.footerText}>
              <Text style={styles.boldText}>{item.total_produced}</Text>{" "}
              {item.isVirtual
                ? "Boards Produced"
                : `/ ${item.total_ordered} Boards`}
            </Text>
          </View>
          {item.last_activity && (
            <View style={styles.footerStat}>
              <Ionicons name="time-outline" size={14} color="#94A3B8" />
              <Text style={styles.timeText}>
                Last:{" "}
                {new Date(item.last_activity).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </Text>
            </View>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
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

      <View style={styles.searchBarWrapper}>
        <View style={styles.searchContainer}>
          <MaterialIcons name="search" size={20} color="#94A3B8" />
          <TextInput
            style={styles.searchInput}
            placeholder="Search order or party..."
            value={search}
            onChangeText={setSearch}
            placeholderTextColor="#94A3B8"
          />
          <TouchableOpacity
            style={[
              styles.filterTrigger,
              isAnyFilterActive && styles.filterTriggerActive,
            ]}
            onPress={() => setShowFilters(!showFilters)}
          >
            <Ionicons
              name="options"
              size={18}
              color={isAnyFilterActive ? "#fff" : "#64748B"}
            />
            <Text
              style={[
                styles.filterTriggerText,
                isAnyFilterActive && styles.filterTriggerTextActive,
              ]}
            >
              Filter
            </Text>
          </TouchableOpacity>
        </View>
        <TouchableOpacity
          style={styles.menuBtn}
          onPress={() => router.push("/more")}
        >
          <Ionicons name="apps" size={22} color="#1E293B" />
        </TouchableOpacity>
      </View>

      {showFilters && (
        <View style={styles.filterTray}>
          {renderFilterSection("GRADE", "grade", filterOptions.grades)}
          {renderFilterSection("FINISH", "finish", filterOptions.finishes)}
          {renderFilterSection(
            "CATEGORY",
            "category",
            filterOptions.categories
          )}
          {renderFilterSection("PAPER", "paper", filterOptions.papers)}
          <TouchableOpacity
            style={styles.clearFilterBtn}
            onPress={() => {
              setActiveFilters({
                grade: "",
                finish: "",
                category: "",
                paper: "",
              });
              setShowFilters(false);
            }}
          >
            <Text style={styles.clearFilterText}>Reset All Filters</Text>
          </TouchableOpacity>
        </View>
      )}

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#0F172A" />
          <Text style={styles.loadingText}>Fetching Production Queue...</Text>
        </View>
      ) : (
        <FlatList
          data={filteredOrders}
          renderItem={renderOrder}
          keyExtractor={(item) => item.pi_number}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={fetchDashboardData}
              tintColor="#0F172A"
            />
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name="funnel-outline" size={48} color="#E2E8F0" />
              <Text style={styles.emptyText}>No matching orders found.</Text>
              {isAnyFilterActive && (
                <TouchableOpacity
                  onPress={() =>
                    setActiveFilters({
                      grade: "",
                      finish: "",
                      category: "",
                      paper: "",
                    })
                  }
                >
                  <Text
                    style={{
                      color: "#6366F1",
                      fontWeight: "700",
                      marginTop: 10,
                    }}
                  >
                    Clear Filters
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F8FAFC" },
  topStatsContainer: {
    padding: 16,
    backgroundColor: "#0F172A",
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    paddingBottom: 40,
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
  searchBarWrapper: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    marginTop: -20,
    marginBottom: 10,
    gap: 10,
  },
  searchContainer: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 14,
    height: 52,
    borderRadius: 16,
    elevation: 4,
    shadowColor: "#000",
    shadowOpacity: 0.1,
    shadowRadius: 10,
  },
  searchInput: {
    flex: 1,
    marginLeft: 10,
    fontSize: 15,
    color: "#1E293B",
    fontWeight: "500",
  },
  filterTrigger: {
    height: 36,
    backgroundColor: "#F1F5F9",
    borderRadius: 10,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    gap: 6,
  },
  filterTriggerActive: { backgroundColor: "#6366F1" },
  filterTriggerText: { fontSize: 13, fontWeight: "700", color: "#64748B" },
  filterTriggerTextActive: { color: "#fff" },
  menuBtn: {
    width: 52,
    height: 52,
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    justifyContent: "center",
    alignItems: "center",
    elevation: 4,
  },
  filterTray: {
    backgroundColor: "#fff",
    marginHorizontal: 16,
    marginBottom: 16,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    elevation: 1,
  },
  filterSection: { marginBottom: 12 },
  filterSectionLabel: {
    fontSize: 9,
    fontWeight: "800",
    color: "#94A3B8",
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  chipScroll: { gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  chipActive: { backgroundColor: "#6366F1", borderColor: "#6366F1" },
  chipText: { fontSize: 11, fontWeight: "700", color: "#64748B" },
  chipTextActive: { color: "#fff" },
  clearFilterBtn: { marginTop: 4, paddingVertical: 8, alignItems: "center" },
  clearFilterText: { fontSize: 11, fontWeight: "800", color: "#EF4444" },
  list: { padding: 16, paddingBottom: 100 },
  card: {
    backgroundColor: "#FFFFFF",
    padding: 16,
    borderRadius: 20,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#F1F5F9",
    elevation: 2,
  },
  cardVirtual: { borderColor: "#C7D2FE", backgroundColor: "#EEF2FF" },
  cardOngoing: { borderColor: "#DBEAFE" },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  piRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  piNumber: { fontSize: 18, fontWeight: "800", color: "#0F172A" },
  textVirtual: { color: "#4338CA" },
  stockBadge: {
    backgroundColor: "#4338CA",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  stockBadgeText: { fontSize: 8, fontWeight: "800", color: "#fff" },
  ongoingBadge: {
    backgroundColor: "#DBEAFE",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  ongoingBadgeText: { fontSize: 8, fontWeight: "800", color: "#1D4ED8" },
  partyName: {
    fontSize: 14,
    color: "#64748B",
    marginTop: 2,
    fontWeight: "500",
  },
  progressTextContainer: { alignItems: "flex-end" },
  progressPercent: { fontSize: 18, fontWeight: "800", color: "#0F172A" },
  textSuccess: { color: "#10B981" },
  textOngoing: { color: "#2563EB" },
  progressBarBg: {
    height: 8,
    backgroundColor: "#F1F5F9",
    borderRadius: 4,
    overflow: "hidden",
    marginBottom: 12,
  },
  progressBarFill: {
    height: "100%",
    backgroundColor: "#CBD5E1",
    borderRadius: 4,
  },
  bgSuccess: { backgroundColor: "#10B981" },
  bgOngoing: { backgroundColor: "#3B82F6" },
  virtualInfo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 12,
  },
  virtualInfoText: { fontSize: 12, color: "#6366F1", fontWeight: "600" },
  cardFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  footerStat: { flexDirection: "row", alignItems: "center", gap: 6 },
  footerText: { fontSize: 13, color: "#475569", fontWeight: "500" },
  boldText: { color: "#1E293B", fontWeight: "700" },
  timeText: { fontSize: 11, color: "#94A3B8" },
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: 12,
  },
  loadingText: { color: "#64748B", fontSize: 14 },
  empty: { padding: 60, alignItems: "center", gap: 12 },
  emptyText: { color: "#94A3B8", fontSize: 15 },
});
