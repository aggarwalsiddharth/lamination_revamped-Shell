import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import ProductionModal from "../components/ProductionModal";
import { supabase } from "../lib/supabase";

type ProductionEntry = {
  id: number;
  created_at: string;
  press_number: number;
  total: number;
  grade: string;
  shift: string;
  production_date: string;
};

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
  paper1_name: string;
  paper2_code: string;
  paper2_name: string;
  quantity: number;
  produced: number;
  pending: number;
  paper1_allocated_stock: number;
  paper1_free_stock: number;
  paper2_allocated_stock: number;
  paper2_free_stock: number;
};

type OrderGroup = {
  pi_number: string;
  party_name: string;
  items: ProductionItem[];
  total_quantity: number;
  total_produced: number;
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
  const [selectedItem, setSelectedItem] = useState<ProductionItem | null>(null);
  const [productionModalVisible, setProductionModalVisible] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [productionLogs, setProductionLogs] = useState<Record<string, ProductionEntry[]>>({});
  const [expandedOrders, setExpandedOrders] = useState<Set<string>>(new Set());
  const [editingLog, setEditingLog] = useState<{
    id: number;
    pressNo: number;
    qty: string;
    isBGrade: boolean;
  } | null>(null);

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

      // Fetch items, production logs, and paper stock in parallel
      const [itemsRes, logsRes, shiftLogsRes, paperStockRes] = await Promise.all([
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
        supabase
          .from("det_paper_stock_duplicate")
          .select("*"),
      ]);

      const items = itemsRes.data || [];
      const logs = logsRes.data || [];
      const shiftLogs = shiftLogsRes.data || [];
      const paperStock = paperStockRes.data || [];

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

        // Get paper stock information
        const paper1Stock = paperStock.find((p) => p.paper_code === item.paper1_code);
        const paper2Stock = paperStock.find((p) => p.paper_code === item.paper2_code);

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
            paper1_name: paper1Stock?.paper_name || item.paper1_code,
            paper2_code: item.paper2_code,
            paper2_name: paper2Stock?.paper_name || item.paper2_code,
            quantity: item.quantity,
            produced: produced,
            pending: pending,
            paper1_allocated_stock: paper1Stock?.ac_room_stock || 0,
            paper1_free_stock: paper1Stock?.paper_stock || 0,
            paper2_allocated_stock: paper2Stock?.ac_room_stock || 0,
            paper2_free_stock: paper2Stock?.paper_stock || 0,
          };

          if (!orderMap.has(item.pi_number)) {
            orderMap.set(item.pi_number, {
              pi_number: item.pi_number,
              party_name: partyName,
              items: [],
              total_quantity: 0,
              total_produced: 0,
              total_pending: 0,
              bagasse_pending: 0,
              non_bagasse_pending: 0,
            });
          }

          const order = orderMap.get(item.pi_number)!;
          order.items.push(productionItem);
          order.total_quantity += item.quantity;
          order.total_produced += produced;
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

      // Fetch production logs for all orders
      if (piNumbers.length > 0) {
        const logsGrouped: Record<string, ProductionEntry[]> = {};
        piNumbers.forEach((piNum) => {
          const orderLogs = logs.filter((l) => l.pi_number === piNum);
          if (orderLogs.length > 0) {
            logsGrouped[piNum] = orderLogs.sort(
              (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
            );
          }
        });
        setProductionLogs(logsGrouped);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const fetchProductionLogs = async (piNumber: string) => {
    try {
      const { data, error } = await supabase
        .from("det_production_data_duplicate")
        .select("*")
        .eq("pi_number", piNumber)
        .order("created_at", { ascending: false });

      if (error) throw error;

      setProductionLogs((prev) => ({
        ...prev,
        [piNumber]: data || [],
      }));
    } catch (error) {
      console.error("Error fetching production logs:", error);
    }
  };

  const handleSaveProduction = async (data: {
    pressNo: number;
    prodQty: string;
    bGradeQty: string;
  }) => {
    if (!selectedItem) return;

    setIsSubmitting(true);
    try {
      const { shift, fullDate } = await getShiftDetails();

      if (editingLog) {
        // Edit mode
        const updatedQty = editingLog.isBGrade ? data.bGradeQty : data.prodQty;
        const { error } = await supabase
          .from("det_production_data_duplicate")
          .update({ press_number: data.pressNo, total: parseInt(updatedQty) })
          .eq("id", editingLog.id);

        if (error) throw error;
        Alert.alert("Success", "Production updated successfully!");
      } else {
        // Create mode
        const goodQty = parseInt(data.prodQty) || 0;
        const bGradeQty = parseInt(data.bGradeQty) || 0;

        const entries = [];

        if (goodQty > 0) {
          entries.push({
            pi_number: selectedItem.pi_number,
            board_category: selectedItem.board_category,
            thickness: selectedItem.thickness,
            size: selectedItem.size,
            finish: selectedItem.finish,
            grade: selectedItem.grade,
            paper1_code: selectedItem.paper1_code,
            paper2_code: selectedItem.paper2_code,
            press_number: data.pressNo,
            total: goodQty,
            shift,
            production_date: fullDate,
          });
        }

        if (bGradeQty > 0) {
          entries.push({
            pi_number: selectedItem.pi_number,
            board_category: selectedItem.board_category,
            thickness: selectedItem.thickness,
            size: selectedItem.size,
            finish: selectedItem.finish,
            grade: "C",
            paper1_code: selectedItem.paper1_code,
            paper2_code: selectedItem.paper2_code,
            press_number: data.pressNo,
            total: bGradeQty,
            shift,
            production_date: fullDate,
          });
        }

        const { error } = await supabase
          .from("det_production_data_duplicate")
          .insert(entries);

        if (error) throw error;
        Alert.alert("Success", "Production logged successfully!");
      }

      setProductionModalVisible(false);
      setSelectedItem(null);
      setEditingLog(null);

      // Refresh data
      await fetchDashboardData();
      if (selectedItem.pi_number) {
        await fetchProductionLogs(selectedItem.pi_number);
      }
    } catch (error) {
      console.error("Error saving production:", error);
      Alert.alert("Error", "Failed to save production. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteProduction = async () => {
    if (!editingLog) return;

    Alert.alert(
      "Delete Entry",
      "Are you sure you want to delete this production entry?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            setIsSubmitting(true);
            try {
              const { error } = await supabase
                .from("det_production_data_duplicate")
                .delete()
                .eq("id", editingLog.id);

              if (error) throw error;

              Alert.alert("Success", "Production entry deleted");
              setProductionModalVisible(false);
              setSelectedItem(null);
              setEditingLog(null);

              // Refresh data
              await fetchDashboardData();
            } catch (error) {
              console.error("Error deleting production:", error);
              Alert.alert("Error", "Failed to delete entry");
            } finally {
              setIsSubmitting(false);
            }
          },
        },
      ]
    );
  };

  const toggleOrderExpansion = (piNumber: string) => {
    const newExpanded = new Set(expandedOrders);
    if (newExpanded.has(piNumber)) {
      newExpanded.delete(piNumber);
    } else {
      newExpanded.add(piNumber);
      // Fetch logs if not already loaded
      if (!productionLogs[piNumber]) {
        fetchProductionLogs(piNumber);
      }
    }
    setExpandedOrders(newExpanded);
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

  const handleItemPress = (item: ProductionItem) => {
    setSelectedItem(item);
    setEditingLog(null);
    setProductionModalVisible(true);
  };

  const handleEditLog = (item: ProductionItem, log: ProductionEntry) => {
    setSelectedItem(item);
    setEditingLog({
      id: log.id,
      pressNo: log.press_number,
      qty: log.total.toString(),
      isBGrade: log.grade === "C",
    });
    setProductionModalVisible(true);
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
            filteredOrderGroups.map((order) => {
              const progress = order.total_quantity > 0
                ? (order.total_produced / order.total_quantity) * 100
                : 0;

              return (
              <View key={order.pi_number} style={styles.orderCard}>
                {/* Order Header */}
                <TouchableOpacity
                  style={styles.orderHeader}
                  onPress={() => toggleOrderExpansion(order.pi_number)}
                  activeOpacity={0.7}
                >
                  <View style={styles.orderInfo}>
                    <View style={styles.orderHeaderRow}>
                      <Text style={styles.orderNumber}>{order.pi_number}</Text>
                      <View style={styles.progressBadge}>
                        <Text style={styles.progressBadgeText}>
                          {Math.round(progress)}%
                        </Text>
                      </View>
                      {productionLogs[order.pi_number] && productionLogs[order.pi_number].length > 0 && (
                        <View style={styles.logsBadge}>
                          <Ionicons name="list" size={10} color="#6366F1" />
                          <Text style={styles.logsBadgeText}>
                            {productionLogs[order.pi_number].length}
                          </Text>
                        </View>
                      )}
                    </View>
                    <Text style={styles.orderParty} numberOfLines={1}>
                      {order.party_name}
                    </Text>
                  </View>
                  <View style={styles.orderStats}>
                    <View style={styles.orderStatItem}>
                      <Text style={styles.orderStatValue}>
                        {order.total_produced.toLocaleString()} / {order.total_quantity.toLocaleString()}
                      </Text>
                      <Text style={styles.orderStatLabel}>done / total</Text>
                    </View>
                    <TouchableOpacity style={styles.expandIcon}>
                      <Ionicons
                        name={expandedOrders.has(order.pi_number) ? "chevron-up" : "chevron-down"}
                        size={20}
                        color="#64748B"
                      />
                    </TouchableOpacity>
                  </View>
                </TouchableOpacity>

                {/* Items Horizontal Scroll */}
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.itemsList}
                >
                  {order.items
                    .sort((a, b) => {
                      // Completion status
                      const aComplete = a.produced >= a.quantity;
                      const bComplete = b.produced >= b.quantity;

                      if (aComplete && !bComplete) return 1; // Completed items to end
                      if (!aComplete && bComplete) return -1;

                      return 0;
                    })
                    .map((item) => {
                    const paperCodes = item.paper1_code === item.paper2_code
                      ? item.paper1_code
                      : `${item.paper1_code} / ${item.paper2_code}`;

                    const paperNames = item.paper1_code === item.paper2_code
                      ? item.paper1_name
                      : `${item.paper1_name} / ${item.paper2_name}`;

                    // Determine completion status and color
                    const isCompleted = item.produced >= item.quantity;
                    const isPartial = item.produced > 0 && item.produced < item.quantity;
                    const isNotStarted = item.produced === 0;

                    let borderColor = "#EF4444"; // Red for not started
                    if (isCompleted) borderColor = "#10B981"; // Green for completed
                    else if (isPartial) borderColor = "#FACC15"; // Yellow for partial

                    // Get logs for this item
                    const itemLogs = productionLogs[order.pi_number]?.filter(
                      (l) =>
                        l.board_category === item.board_category &&
                        parseFloat(l.thickness.toString()) === parseFloat(item.thickness) &&
                        l.size === item.size &&
                        l.finish === item.finish &&
                        (l.grade === item.grade || l.grade === "C") &&
                        l.paper1_code === item.paper1_code &&
                        l.paper2_code === item.paper2_code
                    ) || [];

                    return (
                    <TouchableOpacity
                      key={item.id}
                      style={[styles.itemCard, { borderColor }]}
                      onPress={() => handleItemPress(item)}
                      activeOpacity={0.7}
                    >
                      {/* Paper Codes Header with Category Badge */}
                      <View style={styles.itemHeader}>
                        <Text style={styles.paperCodeHeading} numberOfLines={2} adjustsFontSizeToFit>
                          {paperCodes}
                        </Text>
                        <View
                          style={[
                            styles.categoryBadgeSmall,
                            item.board_category === "BAGASSE" &&
                              styles.categoryBadgeBagasseSmall,
                          ]}
                        >
                          <Text style={styles.categoryTextSmall}>
                            {item.board_category}
                          </Text>
                        </View>
                      </View>

                      {/* Paper Names with Finish */}
                      <View style={styles.itemSubHeader}>
                        <Text style={styles.paperNames} numberOfLines={1}>
                          {paperNames}
                        </Text>
                        <View style={styles.finishBadgeSmall}>
                          <Text style={styles.finishTextSmall}>
                            {item.finish.toUpperCase()}
                          </Text>
                        </View>
                      </View>

                      {/* Specs */}
                      <View style={styles.itemSpecs}>
                        <Text style={styles.specText}>
                          {item.thickness}mm • {item.size} • {item.grade}
                        </Text>
                      </View>

                      {/* Stock Information */}
                      <View style={styles.stockSection}>
                        <View style={styles.stockRow}>
                          <Text style={styles.stockLabel}>AC Stock:</Text>
                          <Text style={styles.stockValue}>
                            {item.paper1_allocated_stock.toLocaleString()}
                            {item.paper1_code !== item.paper2_code &&
                              ` / ${item.paper2_allocated_stock.toLocaleString()}`}
                          </Text>
                        </View>
                        <View style={styles.stockRow}>
                          <Text style={styles.stockLabel}>Free:</Text>
                          <Text style={styles.stockValue}>
                            {item.paper1_free_stock.toLocaleString()}
                            {item.paper1_code !== item.paper2_code &&
                              ` / ${item.paper2_free_stock.toLocaleString()}`}
                          </Text>
                        </View>
                      </View>

                      {/* Production Quantity */}
                      <View style={styles.itemFooter}>
                        <View style={styles.quantityRow}>
                          <Text style={styles.quantityLabel}>Production:</Text>
                          <Text style={[
                            styles.quantityValue,
                            isCompleted && { color: "#10B981" },
                            isPartial && { color: "#FACC15" },
                          ]}>
                            {item.produced.toLocaleString()} / {item.quantity.toLocaleString()}
                          </Text>
                        </View>
                      </View>

                      {/* Production Logs Badges */}
                      {itemLogs.length > 0 && (
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={styles.logsBadgesContainer}
                        >
                          {itemLogs.map((log) => {
                            const formattedDate = new Date(log.production_date).toLocaleDateString("en-GB", {
                              day: "2-digit",
                              month: "short",
                            });
                            return (
                              <TouchableOpacity
                                key={log.id}
                                style={[
                                  styles.logBadge,
                                  log.grade === "C" && styles.logBadgeBGrade,
                                ]}
                                onPress={() => handleEditLog(item, log)}
                                activeOpacity={0.7}
                              >
                                <View style={[
                                  styles.logBadgeHeader,
                                  log.grade === "C" && styles.logBadgeHeaderBGrade,
                                ]}>
                                  <Text style={styles.logBadgeHeaderText}>
                                    {log.grade === "C" ? "B-GRADE" : `Press-${log.press_number}`}
                                  </Text>
                                </View>
                                <View style={styles.logBadgeBody}>
                                  <Text style={[
                                    styles.logBadgeQty,
                                    log.grade === "C" && { color: "#B45309" },
                                  ]}>
                                    {log.total}
                                  </Text>
                                </View>
                                <View style={[
                                  styles.logBadgeFooter,
                                  log.grade === "C" && styles.logBadgeFooterBGrade,
                                ]}>
                                  <Text style={styles.logBadgeFooterText}>
                                    {formattedDate} • {log.shift.toUpperCase()}
                                  </Text>
                                </View>
                              </TouchableOpacity>
                            );
                          })}
                        </ScrollView>
                      )}
                    </TouchableOpacity>
                    );
                  })}
                </ScrollView>

              </View>
              );
            })
          )}
        </View>
      </ScrollView>

      {/* Production Modal */}
      <ProductionModal
        visible={productionModalVisible}
        onClose={() => {
          setProductionModalVisible(false);
          setSelectedItem(null);
          setEditingLog(null);
        }}
        onSave={handleSaveProduction}
        onDelete={editingLog ? handleDeleteProduction : undefined}
        selectedItem={selectedItem}
        isSubmitting={isSubmitting}
        initialData={editingLog}
      />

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
  orderHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 2,
    flexWrap: "wrap",
  },
  orderNumber: {
    fontSize: 15,
    fontWeight: "800",
    color: "#0F172A",
  },
  progressBadge: {
    backgroundColor: "#DBEAFE",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  progressBadgeText: {
    fontSize: 10,
    fontWeight: "800",
    color: "#1E40AF",
  },
  logsBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#EEF2FF",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  logsBadgeText: {
    fontSize: 9,
    fontWeight: "700",
    color: "#6366F1",
  },
  expandIcon: {
    padding: 4,
    marginLeft: 8,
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
    width: 200,
    backgroundColor: "#F8FAFC",
    borderRadius: 12,
    padding: 12,
    borderWidth: 3,
    borderColor: "#E2E8F0",
  },
  itemHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    marginBottom: 8,
  },
  paperCodeHeading: {
    fontSize: 12,
    fontWeight: "800",
    color: "#0F172A",
    flex: 1,
    lineHeight: 14,
    minHeight: 28,
  },
  categoryBadgeSmall: {
    backgroundColor: "#3B82F6",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  categoryBadgeBagasseSmall: {
    backgroundColor: "#10B981",
  },
  categoryTextSmall: {
    fontSize: 8,
    fontWeight: "800",
    color: "#fff",
  },
  itemSubHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  paperNames: {
    fontSize: 9,
    fontWeight: "600",
    color: "#64748B",
    flex: 1,
  },
  finishBadgeSmall: {
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  finishTextSmall: {
    fontSize: 8,
    fontWeight: "800",
    color: "#64748B",
  },
  itemSpecs: {
    marginBottom: 10,
  },
  specText: {
    fontSize: 10,
    fontWeight: "600",
    color: "#64748B",
  },
  stockSection: {
    backgroundColor: "#fff",
    borderRadius: 8,
    padding: 8,
    marginBottom: 10,
    gap: 4,
  },
  stockRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  stockLabel: {
    fontSize: 9,
    fontWeight: "600",
    color: "#94A3B8",
  },
  stockValue: {
    fontSize: 10,
    fontWeight: "700",
    color: "#0F172A",
  },
  itemFooter: {
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    paddingTop: 8,
  },
  quantityRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  quantityLabel: {
    fontSize: 9,
    fontWeight: "600",
    color: "#94A3B8",
  },
  quantityValue: {
    fontSize: 12,
    fontWeight: "800",
    color: "#0F172A",
  },
  logsBadgesContainer: {
    paddingTop: 10,
    gap: 6,
  },
  logBadge: {
    width: 70,
    borderRadius: 8,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#3B82F6",
    backgroundColor: "#fff",
  },
  logBadgeBGrade: {
    borderColor: "#F59E0B",
    backgroundColor: "#FFFBEB",
  },
  logBadgeHeader: {
    backgroundColor: "#3B82F6",
    paddingVertical: 3,
    paddingHorizontal: 4,
  },
  logBadgeHeaderBGrade: {
    backgroundColor: "#F59E0B",
  },
  logBadgeHeaderText: {
    color: "#fff",
    fontSize: 7,
    fontWeight: "800",
    textAlign: "center",
  },
  logBadgeBody: {
    paddingVertical: 6,
    alignItems: "center",
  },
  logBadgeQty: {
    fontSize: 16,
    fontWeight: "800",
    color: "#0F172A",
  },
  logBadgeFooter: {
    backgroundColor: "#3B82F6",
    paddingVertical: 2,
    paddingHorizontal: 4,
  },
  logBadgeFooterBGrade: {
    backgroundColor: "#F59E0B",
  },
  logBadgeFooterText: {
    color: "#fff",
    fontSize: 6,
    fontWeight: "600",
    textAlign: "center",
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
