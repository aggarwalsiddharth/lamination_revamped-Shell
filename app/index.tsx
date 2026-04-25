import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  LayoutAnimation,
  Modal,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  UIManager,
  Platform,
  View,
} from "react-native";
import Svg, { Circle } from "react-native-svg";
import {
  ItemWithLogs,
  OrderItemRow as ItemRow,
  PRESS_COLORS,
  ProductionEntry,
  ProductionItem,
  T,
} from "../components/OrderItemRow";
import PaperPlanningModal from "../components/PaperPlanningModal";
import ProductionModal from "../components/ProductionModal";
import RemarkModal from "../components/RemarkModal";
import StockProductionModal from "../components/StockProductionModal";
import { supabase } from "../lib/supabase";

// Enable LayoutAnimation on Android
if (Platform.OS === "android" && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type OrderGroup = {
  pi_number: string;
  party_name: string;
  status: string;
  items: ProductionItem[];
  total_quantity: number;
  total_produced: number;
  total_pending: number;
  bagasse_quantity: number;
  bagasse_produced: number;
  bagasse_pending: number;
  non_bagasse_quantity: number;
  non_bagasse_produced: number;
  non_bagasse_pending: number;
  papers_in_planning: boolean;
  has_revised_items: boolean;
  revised_date: string | null;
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

// ────────────────────────────────────────────────────────────────────────────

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
  const [productionLogs, setProductionLogs] = useState<
    Record<string, ProductionEntry[]>
  >({});
  // expandedOrders and expandedItemLogs removed — no longer needed with tab-based UI
  const [editingLog, setEditingLog] = useState<{
    id: number;
    pressNo: number;
    qty: string;
    isBGrade: boolean;
  } | null>(null);
  const [stockModalVisible, setStockModalVisible] = useState(false);
  const [stockModalItem, setStockModalItem] = useState<ProductionItem | null>(
    null
  );
  const [stockProductionModalVisible, setStockProductionModalVisible] =
    useState(false);
  const [stockProductionPiNumber, setStockProductionPiNumber] = useState<
    string | undefined
  >(undefined);
  const [selectedPI, setSelectedPI] = useState<string | null>(null);
  const [expandedItems, setExpandedItems] = useState<Set<number>>(new Set());
  const [urgentOrders, setUrgentOrders] = useState<Set<string>>(new Set());
  const [remarkEditItem, setRemarkEditItem] = useState<ProductionItem | null>(null);
  const [paperPlanningOrder, setPaperPlanningOrder] = useState<OrderGroup | null>(null);

  // PI view filter states
  const [filterVisible, setFilterVisible] = useState(false);
  const [filterCategory, setFilterCategory] = useState<string | null>(null);
  const [filterGrade, setFilterGrade] = useState<string | null>(null);
  const [filterFinish, setFilterFinish] = useState<string | null>(null);

  // Stock production logs
  const [stockLogs, setStockLogs] = useState<ProductionEntry[]>([]);
  const [stockSearch, setStockSearch] = useState("");
  const [orderSearch, setOrderSearch] = useState("");

  // Global filter view states
  const [gfStatus, setGfStatus] = useState<string | null>("Production");
  const [gfCategory, setGfCategory] = useState<string | null>(null);
  const [gfGrade, setGfGrade] = useState<string | null>(null);
  const [gfFinish, setGfFinish] = useState<string | null>(null);
  const [gfThickness, setGfThickness] = useState<string | null>(null);
  const [gfSize, setGfSize] = useState<string | null>(null);
  const [gfPaperCode, setGfPaperCode] = useState<string | null>(null);
  const [gfPartyName, setGfPartyName] = useState<string | null>(null);
  const [partyPickerVisible, setPartyPickerVisible] = useState(false);
  const [partySearch, setPartySearch] = useState("");
  const [gfExpandedItems, setGfExpandedItems] = useState<Set<number>>(new Set());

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

      // Fetch production + hold orders
      const { data: piData, error: piError } = await supabase
        .from("pi_data")
        .select('pi_number, "party_name_&_address", status, revised_date, is_urgent')
        .in("status", ["Production", "Hold"])
        .order("created_at", { ascending: false });

      if (piError) throw piError;

      const piNumbers = piData?.map((p) => p.pi_number) || [];

      // Fetch items, production logs, paper stock, board stock, and paper planning in parallel
      const [
        itemsRes,
        logsRes,
        shiftLogsRes,
        paperStockRes,
        boardStockRes,
        paperPlanRes,
      ] = await Promise.all([
        supabase.from("pi_items").select("*").in("pi_number", piNumbers),
        supabase
          .from("det_production_data_duplicate")
          .select("*")
          .in("pi_number", piNumbers),
        supabase
          .from("det_production_data_duplicate")
          .select("total, press_number")
          .eq("production_date", fullDate)
          .eq("shift", shift),
        supabase.from("det_paper_stock_duplicate").select("*"),
        supabase.from("det_laminated_board_stock_duplicate").select("*"),
        supabase
          .from("paper_production_plan")
          .select("pi_number")
          .in("pi_number", piNumbers)
          .in("status", ["planned", "in_progress"]),
      ]);

      const items = itemsRes.data || [];
      const logs = logsRes.data || [];
      const shiftLogs = shiftLogsRes.data || [];
      const paperStock = paperStockRes.data || [];
      const boardStock = boardStockRes.data || [];
      const paperPlanData = paperPlanRes.data || [];

      // Create a Set of PI numbers that have papers in planning
      const piNumbersInPlanning = new Set(
        paperPlanData.map((p: any) => p.pi_number)
      );

      // Helper to get matching board stock for an item
      const getMatchingBoardStock = (item: any) => {
        const matching = boardStock.filter(
          (s: any) =>
            s.board_category === item.board_category &&
            parseFloat(s.thickness) === parseFloat(item.thickness) &&
            s.size === item.size &&
            s.grade === item.grade &&
            s.finish === item.finish &&
            s.paper1_code === item.paper1_code &&
            s.paper2_code === item.paper2_code
        );
        return {
          free: matching
            .filter((s: any) => s.status === "FREE")
            .reduce((sum: number, s: any) => sum + (s.quantity || 0), 0),
          allocated: matching
            .filter((s: any) => s.status === "ALLOCATED")
            .reduce((sum: number, s: any) => sum + (s.quantity || 0), 0),
        };
      };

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
        // Use pi_item_id for precise matching, fallback to field matching for old logs
        const produced = logs
          .filter((l) => {
            if (l.pi_item_id) return l.pi_item_id === item.id && l.grade === item.grade;
            return (
              l.pi_number === item.pi_number &&
              l.board_category === item.board_category &&
              parseFloat(l.thickness) === parseFloat(item.thickness) &&
              l.size === item.size &&
              l.finish === item.finish &&
              l.grade === item.grade &&
              l.paper1_code === item.paper1_code &&
              l.paper2_code === item.paper2_code
            );
          })
          .reduce((sum, curr) => sum + curr.total, 0);

        const pending = Math.max(0, item.quantity - produced);

        // Get paper stock information
        const paper1Stock = paperStock.find(
          (p) => p.paper_code === item.paper1_code
        );
        const paper2Stock = paperStock.find(
          (p) => p.paper_code === item.paper2_code
        );

        // Get laminated board stock information
        const boardStockInfo = getMatchingBoardStock(item);

        // Include all items (both completed and pending)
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
          paper1_url: paper1Stock?.paper_url || "",
          paper2_code: item.paper2_code,
          paper2_name: paper2Stock?.paper_name || item.paper2_code,
          paper2_url: paper2Stock?.paper_url || "",
          quantity: item.quantity,
          produced: produced,
          pending: pending,
          paper1_allocated_stock: paper1Stock?.ac_room_stock || 0,
          paper1_free_stock: paper1Stock?.paper_stock || 0,
          paper2_allocated_stock: paper2Stock?.ac_room_stock || 0,
          paper2_free_stock: paper2Stock?.paper_stock || 0,
          board_free_stock: boardStockInfo.free,
          board_allocated_stock: boardStockInfo.allocated,
          remarks: item.remark || undefined,
          remark_audio_url: item.remark_audio_url || null,
          is_revised: item.is_revised || false,
        };

        if (!orderMap.has(item.pi_number)) {
          orderMap.set(item.pi_number, {
            pi_number: item.pi_number,
            party_name: partyName,
            status: piInfo?.status || "Production",
            items: [],
            total_quantity: 0,
            total_produced: 0,
            total_pending: 0,
            bagasse_quantity: 0,
            bagasse_produced: 0,
            bagasse_pending: 0,
            non_bagasse_quantity: 0,
            non_bagasse_produced: 0,
            non_bagasse_pending: 0,
            papers_in_planning: piNumbersInPlanning.has(item.pi_number),
            has_revised_items: false,
            revised_date: piInfo?.revised_date || null,
          });
        }

        const order = orderMap.get(item.pi_number)!;
        order.items.push(productionItem);
        if (item.is_revised) order.has_revised_items = true;
        order.total_quantity += item.quantity;
        order.total_produced += produced;
        order.total_pending += pending;

        if (item.board_category === "BAGASSE") {
          order.bagasse_quantity += item.quantity;
          order.bagasse_produced += produced;
          order.bagasse_pending += pending;
        } else {
          order.non_bagasse_quantity += item.quantity;
          order.non_bagasse_produced += produced;
          order.non_bagasse_pending += pending;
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

      // Build urgent orders set from database
      const urgentSet = new Set<string>();
      piData?.forEach((p) => {
        if (p.is_urgent) urgentSet.add(p.pi_number);
      });
      setUrgentOrders(urgentSet);

      // Auto-select first PI if none selected (or if selected PI no longer exists)
      setSelectedPI((prev) => {
        if (prev && groups.some((g) => g.pi_number === prev)) return prev;
        return groups.length > 0 ? groups[0].pi_number : null;
      });

      // Fetch production logs for all orders
      if (piNumbers.length > 0) {
        const logsGrouped: Record<string, ProductionEntry[]> = {};
        piNumbers.forEach((piNum) => {
          const orderLogs = logs.filter((l) => l.pi_number === piNum);
          if (orderLogs.length > 0) {
            logsGrouped[piNum] = orderLogs.sort(
              (a, b) =>
                new Date(b.created_at).getTime() -
                new Date(a.created_at).getTime()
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

  const fetchStockLogs = async () => {
    try {
      const { fullDate, shift } = shiftStats;
      if (!fullDate || !shift) return;
      const stockPiNumber = `STOCK-${fullDate.replace(/-/g, "")}-${shift}`;
      const { data, error } = await supabase
        .from("det_production_data_duplicate")
        .select("*")
        .eq("pi_number", stockPiNumber)
        .order("created_at", { ascending: false });
      if (error) throw error;
      setStockLogs((data as ProductionEntry[]) || []);
    } catch (error) {
      console.error("Error fetching stock logs:", error);
    }
  };

  const handleSaveProduction = useCallback(
    async (data: { pressNo: number; prodQty: string; bGradeQty: string }) => {
      if (!selectedItem) return;

      // Use cached shift details from shiftStats - no async call needed
      const { shift, fullDate } = shiftStats;
      if (!shift || !fullDate) return;

      // Store pi_number before clearing state
      const piNumber = selectedItem.pi_number;
      const isEditing = !!editingLog;

      // Remember last used press for smart defaults
      AsyncStorage.setItem("@last_press", data.pressNo.toString());

      setIsSubmitting(true);
      try {
        if (editingLog) {
          // Edit mode - use update_production_v2 RPC
          const updatedQty = editingLog.isBGrade
            ? data.bGradeQty
            : data.prodQty;
          const { error } = await supabase.rpc("update_production_v2", {
            p_id: editingLog.id,
            p_press_number: data.pressNo,
            p_total: parseInt(updatedQty),
          });

          if (error) throw error;
        } else {
          // Create mode - use log_production_v2 RPC
          const goodQty = parseInt(data.prodQty) || 0;
          const bGradeQty = parseInt(data.bGradeQty) || 0;

          // Log good grade production
          if (goodQty > 0) {
            const { error } = await supabase.rpc("log_production_v2", {
              p_pi_number: selectedItem.pi_number,
              p_board_category: selectedItem.board_category,
              p_thickness: parseFloat(selectedItem.thickness),
              p_size: selectedItem.size,
              p_finish: selectedItem.finish,
              p_paper1_code: selectedItem.paper1_code,
              p_paper2_code: selectedItem.paper2_code,
              p_grade: selectedItem.grade,
              p_total: goodQty,
              p_press_number: data.pressNo,
              p_production_date: fullDate,
              p_shift: shift,
              p_party_name: selectedItem.party_name,
              p_pi_item_id: selectedItem.id,
            });
            if (error) throw error;
          }

          // Log B-grade production (grade "C")
          if (bGradeQty > 0) {
            const { error } = await supabase.rpc("log_production_v2", {
              p_pi_number: selectedItem.pi_number,
              p_board_category: selectedItem.board_category,
              p_thickness: parseFloat(selectedItem.thickness),
              p_size: selectedItem.size,
              p_finish: selectedItem.finish,
              p_paper1_code: selectedItem.paper1_code,
              p_paper2_code: selectedItem.paper2_code,
              p_grade: "C",
              p_total: bGradeQty,
              p_press_number: data.pressNo,
              p_production_date: fullDate,
              p_shift: shift,
              p_party_name: selectedItem.party_name,
              p_pi_item_id: selectedItem.id,
            });
            if (error) throw error;
          }
        }

        // Close modal IMMEDIATELY after successful save - don't wait for refresh
        setProductionModalVisible(false);
        setSelectedItem(null);
        setEditingLog(null);
        setIsSubmitting(false);

        // Show brief success feedback
        Alert.alert("Success", isEditing ? "Updated!" : "Logged!");

        // Refresh data in background - user can continue working
        fetchDashboardData();
        if (piNumber.startsWith("STOCK-")) {
          fetchStockLogs();
        } else {
          fetchProductionLogs(piNumber);
        }
      } catch (error) {
        console.error("Error saving production:", error);
        Alert.alert("Error", "Failed to save. Please try again.");
        setIsSubmitting(false);
      }
    },
    [selectedItem, editingLog, shiftStats]
  );

  const handleDeleteProduction = useCallback(async () => {
    if (!editingLog || !selectedItem) return;

    const isStockEntry = selectedItem.pi_number.startsWith("STOCK-");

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
              // Use delete_production_v2 RPC to properly restore stock and paper
              const { error } = await supabase.rpc("delete_production_v2", {
                p_id: editingLog.id,
              });

              if (error) throw error;

              // For non-stock entries, clean up extra pi_items if no logs remain
              if (!isStockEntry) {
                // Check for remaining logs using item ID
                const { data: remainingLogs } = await supabase
                  .from("det_production_data_duplicate")
                  .select("id")
                  .eq("pi_item_id", selectedItem.id)
                  .limit(1);

                if (!remainingLogs || remainingLogs.length === 0) {
                  const { data: piItem } = await supabase
                    .from("pi_items")
                    .select("id, is_extra")
                    .eq("id", selectedItem.id)
                    .maybeSingle();

                  if (piItem && piItem.is_extra === true) {
                    await supabase.from("pi_items").delete().eq("id", piItem.id);
                  }
                }
              }

              Alert.alert("Success", "Production entry deleted");
              setProductionModalVisible(false);
              setSelectedItem(null);
              setEditingLog(null);

              // Refresh data
              await fetchDashboardData();
              if (isStockEntry) fetchStockLogs();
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
  }, [editingLog, selectedItem]);

  useFocusEffect(
    useCallback(() => {
      fetchDashboardData();
    }, [])
  );

  const toggleUrgentOrder = useCallback(async (piNumber: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const isCurrentlyUrgent = urgentOrders.has(piNumber);
    // Optimistic update
    setUrgentOrders(prev => {
      const next = new Set(prev);
      if (isCurrentlyUrgent) next.delete(piNumber);
      else next.add(piNumber);
      return next;
    });
    // Persist to database
    const { error } = await supabase
      .from("pi_data")
      .update({ is_urgent: !isCurrentlyUrgent })
      .eq("pi_number", piNumber);
    if (error) {
      console.error("Error toggling urgent:", error);
      // Revert on failure
      setUrgentOrders(prev => {
        const next = new Set(prev);
        if (isCurrentlyUrgent) next.add(piNumber);
        else next.delete(piNumber);
        return next;
      });
    }
  }, [urgentOrders]);

  const handleSendToReady = useCallback(async (order: OrderGroup) => {
    Alert.alert(
      "Mark as Ready",
      `Move ${order.pi_number} to Ready status? It will be removed from the production queue.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Mark Ready",
          onPress: async () => {
            try {
              const { error } = await supabase
                .from("pi_data")
                .update({ status: "Ready" })
                .eq("pi_number", order.pi_number);

              if (error) throw error;

              Alert.alert("Success", `${order.pi_number} moved to Ready!`);
              fetchDashboardData();
            } catch (error) {
              console.error("Error updating status:", error);
              Alert.alert("Error", "Failed to update order status.");
            }
          },
        },
      ]
    );
  }, []);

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

  // Check if any filter is active
  const hasActiveFilters = filterCategory || filterGrade || filterFinish;

  const filteredOrderGroups = useMemo(() => {
    const query = search.toLowerCase().trim();

    // If no search and no filters, return all
    if (!query && !filterCategory && !filterGrade && !filterFinish) {
      return orderGroups;
    }

    return orderGroups
      .map((group) => {
        // First apply item-level filters (category, grade, finish)
        let filteredItems = group.items;

        if (filterCategory) {
          filteredItems = filteredItems.filter(
            (item) => item.board_category === filterCategory
          );
        }
        if (filterGrade) {
          filteredItems = filteredItems.filter(
            (item) => item.grade === filterGrade
          );
        }
        if (filterFinish) {
          filteredItems = filteredItems.filter(
            (item) => item.finish === filterFinish
          );
        }

        // Then apply search query if present
        if (query) {
          const piMatch = group.pi_number.toLowerCase().includes(query);
          const partyMatch = group.party_name.toLowerCase().includes(query);

          if (!piMatch && !partyMatch) {
            // Filter items by search query too
            filteredItems = filteredItems.filter(
              (item) =>
                item.board_category.toLowerCase().includes(query) ||
                item.finish.toLowerCase().includes(query) ||
                item.size.toLowerCase().includes(query)
            );
          }
        }

        if (filteredItems.length > 0) {
          return {
            ...group,
            items: filteredItems,
          };
        }

        return null;
      })
      .filter((g) => g !== null) as OrderGroup[];
  }, [search, orderGroups, filterCategory, filterGrade, filterFinish]);

  // Get unique values for filter options from all items
  const filterOptions = useMemo(() => {
    const categories = new Set<string>();
    const grades = new Set<string>();
    const finishes = new Set<string>();

    orderGroups
      .filter((g) => g.status === "Production")
      .forEach((group) => {
        group.items.forEach((item) => {
          if (item.board_category) categories.add(item.board_category);
          if (item.grade) grades.add(item.grade);
          if (item.finish) finishes.add(item.finish);
        });
      });

    return {
      categories: Array.from(categories).sort(),
      grades: Array.from(grades).sort(),
      finishes: Array.from(finishes).sort(),
    };
  }, [orderGroups]);

  // Reset all filters
  const resetFilters = useCallback(() => {
    setFilterCategory(null);
    setFilterGrade(null);
    setFilterFinish(null);
    setFilterVisible(false);
  }, []);

  const handleSelectTab = useCallback((piNumber: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSelectedPI(piNumber);
    setExpandedItems(new Set());
  }, []);

  // Fetch stock logs when stock tab is selected
  useEffect(() => {
    if (selectedPI === "__STOCK__" && shiftStats.fullDate && shiftStats.shift) {
      fetchStockLogs();
    }
  }, [selectedPI, shiftStats.fullDate, shiftStats.shift]);

  const toggleExpandItem = useCallback((id: number) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpandedItems(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleItemPress = useCallback((item: ProductionItem) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setSelectedItem(item);
    setEditingLog(null);
    setProductionModalVisible(true);
  }, []);

  const handleEditLog = useCallback(
    (item: ProductionItem, log: ProductionEntry) => {
      // Set all data and show modal simultaneously - no delays
      setSelectedItem(item);
      setEditingLog({
        id: log.id,
        pressNo: log.press_number,
        qty: log.total.toString(),
        isBGrade: log.grade === "C",
      });
      setProductionModalVisible(true);
    },
    []
  );

  const handleCloseModal = useCallback(() => {
    setProductionModalVisible(false);
    setSelectedItem(null);
    setEditingLog(null);
  }, []);

  const handleEditStockLog = useCallback((log: ProductionEntry) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    // Create a synthetic ProductionItem from the stock log for the ProductionModal
    const syntheticItem: ProductionItem = {
      id: log.id,
      pi_number: log.pi_number || "",
      party_name: "STOCK",
      board_category: log.board_category,
      thickness: log.thickness,
      size: log.size,
      finish: log.finish,
      grade: log.grade,
      paper1_code: log.paper1_code,
      paper1_name: "",
      paper1_url: "",
      paper2_code: log.paper2_code,
      paper2_name: "",
      paper2_url: "",
      quantity: 0,
      produced: 0,
      pending: 0,
      paper1_allocated_stock: 0,
      paper1_free_stock: 0,
      paper2_allocated_stock: 0,
      paper2_free_stock: 0,
      board_free_stock: 0,
      board_allocated_stock: 0,
    };
    setSelectedItem(syntheticItem);
    setEditingLog({
      id: log.id,
      pressNo: log.press_number,
      qty: log.total.toString(),
      isBGrade: log.grade === "C",
    });
    setProductionModalVisible(true);
  }, []);

  const handleOpenStockModal = useCallback((item: ProductionItem) => {
    setStockModalItem(item);
    setStockModalVisible(true);
  }, []);

  const handleCloseStockModal = useCallback(() => {
    setStockModalVisible(false);
    setStockModalItem(null);
  }, []);

  const handleEditRemark = useCallback((item: ProductionItem) => {
    setRemarkEditItem(item);
  }, []);

  const handleAddFromStock = useCallback(
    async (data: { qty: string }) => {
      if (!stockModalItem) return;

      const qtyToAdd = parseInt(data.qty) || 0;
      if (qtyToAdd <= 0) {
        Alert.alert("Invalid Quantity", "Please enter a valid quantity.");
        return;
      }
      if (qtyToAdd > stockModalItem.board_free_stock) {
        Alert.alert(
          "Insufficient Stock",
          `Only ${stockModalItem.board_free_stock} available in free stock.`
        );
        return;
      }

      const { shift, fullDate } = shiftStats;
      if (!shift || !fullDate) return;

      const piNumber = stockModalItem.pi_number;

      setIsSubmitting(true);
      try {
        // Use log_production_v2 RPC with FROM_STOCK source
        // This handles: deduct from FREE, add to ALLOCATED, insert log
        const { error } = await supabase.rpc("log_production_v2", {
          p_pi_number: stockModalItem.pi_number,
          p_board_category: stockModalItem.board_category,
          p_thickness: parseFloat(stockModalItem.thickness),
          p_size: stockModalItem.size,
          p_finish: stockModalItem.finish,
          p_paper1_code: stockModalItem.paper1_code,
          p_paper2_code: stockModalItem.paper2_code,
          p_grade: stockModalItem.grade,
          p_total: qtyToAdd,
          p_press_number: 0,
          p_production_date: fullDate,
          p_shift: shift,
          p_party_name: stockModalItem.party_name,
          p_source: "FROM_STOCK",
          p_pi_item_id: stockModalItem.id,
        });

        if (error) throw error;

        // Close modal and refresh
        setStockModalVisible(false);
        setStockModalItem(null);
        setIsSubmitting(false);

        Alert.alert("Success", `Added ${qtyToAdd} from stock!`);

        // Refresh data
        fetchDashboardData();
        fetchProductionLogs(piNumber);
      } catch (error) {
        console.error("Error adding from stock:", error);
        Alert.alert("Error", "Failed to add from stock. Please try again.");
        setIsSubmitting(false);
      }
    },
    [stockModalItem, shiftStats]
  );

  // Open stock production modal (for stock or extra item)
  const handleOpenStockProductionModal = useCallback((piNumber?: string) => {
    setStockProductionPiNumber(piNumber);
    setStockProductionModalVisible(true);
  }, []);

  const handleCloseStockProductionModal = useCallback(() => {
    setStockProductionModalVisible(false);
    setStockProductionPiNumber(undefined);
  }, []);

  // Handle stock/extra item production save
  const handleSaveStockProduction = useCallback(
    async (data: {
      board_category: string;
      thickness: string;
      size: string;
      finish: string;
      grade: string;
      paper1_code: string;
      paper2_code: string;
      pressNo: number;
      prodQty: string;
      bGradeQty: string;
      approved_by?: string;
    }) => {
      const { shift, fullDate } = shiftStats;
      if (!shift || !fullDate) return;

      // Generate pi_number for stock items: STOCK-YYYYMMDD-Shift
      const piNumber =
        stockProductionPiNumber ||
        `STOCK-${fullDate.replace(/-/g, "")}-${shift}`;

      setIsSubmitting(true);
      try {
        const goodQty = parseInt(data.prodQty) || 0;
        const bGradeQty = parseInt(data.bGradeQty) || 0;
        const totalQty = goodQty + bGradeQty;

        // If this is for an existing order (extra item), create a pi_items entry first
        let piItemId: number | null = null;
        if (stockProductionPiNumber && totalQty > 0) {
          // Check if this exact item already exists in the order
          const { data: existingItem } = await supabase
            .from("pi_items")
            .select("id")
            .eq("pi_number", stockProductionPiNumber)
            .eq("board_category", data.board_category)
            .eq("thickness", data.thickness)
            .eq("size", data.size)
            .eq("finish", data.finish)
            .eq("grade", data.grade)
            .eq("paper1_code", data.paper1_code)
            .eq("paper2_code", data.paper2_code)
            .maybeSingle();

          if (existingItem) {
            piItemId = existingItem.id;
          } else {
            // Create new pi_item and get the ID back
            const { data: newItem, error: itemError } = await supabase
              .from("pi_items")
              .insert({
                pi_number: stockProductionPiNumber,
                board_category: data.board_category,
                thickness: data.thickness,
                size: data.size,
                finish: data.finish,
                grade: data.grade,
                paper1_code: data.paper1_code,
                paper2_code: data.paper2_code,
                quantity: totalQty,
                is_extra: true,
                ...(data.approved_by ? { approved_by: data.approved_by } : {}),
              })
              .select("id")
              .single();

            if (itemError) throw itemError;
            piItemId = newItem.id;
          }
        }

        // Log good grade production
        if (goodQty > 0) {
          const { error } = await supabase.rpc("log_production_v2", {
            p_pi_number: piNumber,
            p_board_category: data.board_category,
            p_thickness: parseFloat(data.thickness),
            p_size: data.size,
            p_finish: data.finish,
            p_paper1_code: data.paper1_code,
            p_paper2_code: data.paper2_code,
            p_grade: data.grade,
            p_total: goodQty,
            p_press_number: data.pressNo,
            p_production_date: fullDate,
            p_shift: shift,
            p_party_name: stockProductionPiNumber ? null : "STOCK",
            p_source: null,
            ...(piItemId ? { p_pi_item_id: piItemId } : {}),
          });
          if (error) throw error;
        }

        // Log B-grade production
        if (bGradeQty > 0) {
          const { error } = await supabase.rpc("log_production_v2", {
            p_pi_number: piNumber,
            p_board_category: data.board_category,
            p_thickness: parseFloat(data.thickness),
            p_size: data.size,
            p_finish: data.finish,
            p_paper1_code: data.paper1_code,
            p_paper2_code: data.paper2_code,
            p_grade: "C",
            p_total: bGradeQty,
            p_press_number: data.pressNo,
            p_production_date: fullDate,
            p_shift: shift,
            p_party_name: stockProductionPiNumber ? null : "STOCK",
            p_source: null,
            ...(piItemId ? { p_pi_item_id: piItemId } : {}),
          });
          if (error) throw error;
        }

        setStockProductionModalVisible(false);
        setStockProductionPiNumber(undefined);
        setIsSubmitting(false);

        Alert.alert(
          "Success",
          stockProductionPiNumber
            ? "Extra item added!"
            : "Stock production logged!"
        );

        fetchDashboardData();
        if (stockProductionPiNumber) {
          fetchProductionLogs(stockProductionPiNumber);
        }
        fetchStockLogs();
      } catch (error) {
        console.error("Error saving stock production:", error);
        Alert.alert("Error", "Failed to save. Please try again.");
        setIsSubmitting(false);
      }
    },
    [shiftStats, stockProductionPiNumber]
  );

  // Handle saving to general stock (when user picks "General Stock" from a proforma modal)
  const handleSaveToGeneralStock = useCallback(
    async (data: {
      board_category: string;
      thickness: string;
      size: string;
      finish: string;
      grade: string;
      paper1_code: string;
      paper2_code: string;
      pressNo: number;
      prodQty: string;
      bGradeQty: string;
    }) => {
      const savedPiNumber = stockProductionPiNumber;
      setStockProductionPiNumber(undefined);
      try {
        await handleSaveStockProduction(data);
      } finally {
        setStockProductionPiNumber(savedPiNumber);
      }
    },
    [stockProductionPiNumber, handleSaveStockProduction]
  );

  // Send order to paper planning
  const handleOpenPaperPlanning = useCallback((order: OrderGroup) => {
    setPaperPlanningOrder(order);
  }, []);

  const navigateToShiftHistory = useCallback(
    (pressNum?: number) => {
      router.push({
        pathname: "/history",
        params: {
          date: shiftStats.fullDate,
          shift: shiftStats.shift,
          press: pressNum || undefined,
        },
      });
    },
    [router, shiftStats.fullDate, shiftStats.shift]
  );

  // Memoize sorted items and pre-compute logs for each item to avoid filtering on every render
  const sortedOrderGroups = useMemo(() => {
    const mapped = filteredOrderGroups.map((order) => ({
      ...order,
      sortedItems: [...order.items]
        .sort((a, b) => {
          // Completed items always at the bottom
          const aComplete = a.produced >= a.quantity;
          const bComplete = b.produced >= b.quantity;
          if (aComplete && !bComplete) return 1;
          if (!aComplete && bComplete) return -1;
          // Then sort by: board_category, grade, finish, size
          if (a.board_category !== b.board_category) return a.board_category.localeCompare(b.board_category);
          if (a.grade !== b.grade) return a.grade.localeCompare(b.grade);
          if (a.finish !== b.finish) return a.finish.localeCompare(b.finish);
          if (a.size !== b.size) return a.size.localeCompare(b.size);
          return 0;
        })
        .map((item) => ({
          ...item,
          itemLogs:
            productionLogs[order.pi_number]?.filter(
              (l) =>
                l.board_category === item.board_category &&
                parseFloat(l.thickness.toString()) ===
                  parseFloat(item.thickness) &&
                l.size === item.size &&
                l.finish === item.finish &&
                (l.grade === item.grade || l.grade === "C") &&
                l.paper1_code === item.paper1_code &&
                l.paper2_code === item.paper2_code
            ) || [],
        })),
    }));
    // Urgent orders float to front
    mapped.sort((a, b) => {
      const aU = urgentOrders.has(a.pi_number) ? 0 : 1;
      const bU = urgentOrders.has(b.pi_number) ? 0 : 1;
      return aU - bU;
    });
    return mapped;
  }, [filteredOrderGroups, productionLogs, urgentOrders]);

  // Derive the currently selected order and its items
  const selectedOrder = useMemo(() => {
    if (!selectedPI) return null;
    return sortedOrderGroups.find((o) => o.pi_number === selectedPI) || null;
  }, [selectedPI, sortedOrderGroups]);

  const selectedOrderStats = useMemo(() => {
    if (!selectedOrder) return null;
    const items = selectedOrder.sortedItems;
    const done = items.filter((i) => i.produced >= i.quantity).length;
    const partial = items.filter((i) => i.produced > 0 && i.produced < i.quantity).length;
    const notStarted = items.filter((i) => i.produced === 0).length;
    return { total: items.length, done, partial, notStarted };
  }, [selectedOrder]);

  // Compute overall stats for home view (must be before early return to respect rules of hooks)
  const overallStats = useMemo(() => {
    const totalOrders = sortedOrderGroups.length;
    const totalItems = sortedOrderGroups.reduce((s, o) => s + o.items.length, 0);
    const totalQty = sortedOrderGroups.reduce((s, o) => s + o.total_quantity, 0);
    const totalProduced = sortedOrderGroups.reduce((s, o) => s + o.total_produced, 0);
    const totalPending = sortedOrderGroups.reduce((s, o) => s + o.total_pending, 0);
    return { totalOrders, totalItems, totalQty, totalProduced, totalPending };
  }, [sortedOrderGroups]);

  // ── Global filter view: all items across all orders (independent of PI-view filters) ──
  const allItemsFlat = useMemo(() => {
    const items: (ItemWithLogs & { pi_number: string; party_name: string; order_status: string })[] = [];
    for (const order of orderGroups) {
      const logs = productionLogs[order.pi_number] || [];
      for (const item of order.items) {
        const itemLogs = logs.filter(
          (l) =>
            l.board_category === item.board_category &&
            parseFloat(l.thickness.toString()) === parseFloat(item.thickness) &&
            l.size === item.size &&
            l.finish === item.finish &&
            (l.grade === item.grade || l.grade === "C") &&
            l.paper1_code === item.paper1_code &&
            l.paper2_code === item.paper2_code
        );
        items.push({ ...item, itemLogs, pi_number: order.pi_number, party_name: order.party_name, order_status: order.status });
      }
    }
    return items;
  }, [orderGroups, productionLogs]);

  const gfUniqueValues = useMemo(() => ({
    statuses: [...new Set(allItemsFlat.map(i => i.order_status))].filter(Boolean).sort(),
    categories: [...new Set(allItemsFlat.map(i => i.board_category))].filter(Boolean).sort(),
    grades: [...new Set(allItemsFlat.map(i => i.grade))].filter(Boolean).sort(),
    finishes: [...new Set(allItemsFlat.map(i => i.finish))].filter(Boolean).sort(),
    thicknesses: [...new Set(allItemsFlat.map(i => i.thickness))].filter(Boolean).sort(),
    sizes: [...new Set(allItemsFlat.map(i => i.size))].filter(Boolean).sort(),
    paperCodes: [...new Set(allItemsFlat.flatMap(i => [i.paper1_code, i.paper2_code]))].filter(Boolean).sort(),
    partyNames: [...new Set(allItemsFlat.map(i => i.party_name))].filter(Boolean).sort(),
  }), [allItemsFlat]);

  const gfFilteredItems = useMemo(() => {
    return allItemsFlat.filter(item => {
      if (gfStatus && item.order_status !== gfStatus) return false;
      if (gfCategory && item.board_category !== gfCategory) return false;
      if (gfGrade && item.grade !== gfGrade) return false;
      if (gfFinish && item.finish !== gfFinish) return false;
      if (gfThickness && item.thickness !== gfThickness) return false;
      if (gfSize && item.size !== gfSize) return false;
      if (gfPaperCode && item.paper1_code !== gfPaperCode && item.paper2_code !== gfPaperCode) return false;
      if (gfPartyName && item.party_name !== gfPartyName) return false;
      return true;
    });
  }, [allItemsFlat, gfStatus, gfCategory, gfGrade, gfFinish, gfThickness, gfSize, gfPaperCode, gfPartyName]);

  const gfToggleExpand = useCallback((id: number) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setGfExpandedItems(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  if (loading && !refreshing) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="light" />
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#fff" />
          <Text style={[styles.loadingText, { color: "#94A3B8" }]}>Loading production queue...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />
      <View style={styles.container}>
      {/* ── Top Bar: shift info on Home, PI heading when selected ── */}
      <View style={styles.topBar}>
        {selectedPI === "__STOCK__" ? (
          <>
            <View style={styles.topBarPILeft}>
              <Text style={styles.topBarPINumber}>Stock Production</Text>
              <Text style={styles.topBarPIParty}>{shiftStats.shift} · {shiftStats.dateStr}</Text>
            </View>
            <View style={styles.topBarPIActions}>
              <TouchableOpacity
                style={styles.topBarBtn}
                onPress={() => {
                  setSearch("");
                  setFilterVisible(!filterVisible);
                }}
                activeOpacity={0.7}
              >
                <Ionicons name="search" size={14} color={filterVisible || search ? "#3B82F6" : "#94A3B8"} />
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.topBarBtn, styles.topBarBtnAddStock]}
                onPress={() => handleOpenStockProductionModal()}
                activeOpacity={0.7}
              >
                <Ionicons name="add-circle" size={16} color="#fff" />
                <Text style={styles.topBarBtnAddStockLabel}>Add New Item</Text>
              </TouchableOpacity>
            </View>
          </>
        ) : selectedPI === "__FILTER__" ? (
          <View style={styles.topBarPILeft}>
            <Text style={styles.topBarPINumber}>All Items</Text>
            <Text style={styles.topBarPIParty}>Tap chips to filter · Long-press to clear</Text>
          </View>
        ) : selectedPI && selectedOrder ? (
          <>
            <View style={styles.topBarPILeft}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Text style={styles.topBarPINumber}>{selectedOrder.pi_number}</Text>
                {selectedOrder.revised_date && (
                  <View style={styles.topBarRevisedBadge}>
                    <Text style={styles.topBarRevisedText}>
                      REVISED {new Date(selectedOrder.revised_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" }).toUpperCase()}
                    </Text>
                  </View>
                )}
              </View>
              <Text style={styles.topBarPIParty} numberOfLines={1}>{selectedOrder.party_name}</Text>
            </View>
            {/* Center: totals + item-wise breakdown */}
            <View style={styles.topBarCenter}>
              <View style={styles.topBarPIBadges}>
                <Text style={styles.topBarBadgeDone}>{selectedOrder.total_produced}</Text>
                <Text style={styles.topBarBadgeSep}>/</Text>
                <Text style={styles.topBarBadgeTotal}>{selectedOrder.total_quantity}</Text>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.breakdownContent}>
                {(() => {
                  // Group by category abbreviation + grade + thickness
                  const catAbbr: Record<string, string> = { BAGASSE: "BAG", INDUSTRIAL: "INT", IVORY: "IVR" };
                  const map: Record<string, { produced: number; total: number }> = {};
                  selectedOrder.items.forEach((item) => {
                    const cat = catAbbr[item.board_category] || item.board_category.slice(0, 3).toUpperCase();
                    const key = `${cat} ${item.grade} ${item.thickness}mm`;
                    if (!map[key]) map[key] = { produced: 0, total: 0 };
                    map[key].produced += item.produced;
                    map[key].total += item.quantity;
                  });
                  return Object.entries(map).map(([label, v]) => (
                    <View key={label} style={[styles.breakdownPill, v.produced >= v.total && styles.breakdownPillDone]}>
                      <Text style={styles.breakdownLabel}>{label}</Text>
                      <Text style={styles.breakdownValue}>{v.produced}/{v.total}</Text>
                    </View>
                  ));
                })()}
              </ScrollView>
            </View>
            <View style={styles.topBarPIActions}>
              <TouchableOpacity
                style={[styles.topBarBtn, urgentOrders.has(selectedOrder.pi_number) && styles.topBarBtnUrgentActive]}
                onPress={() => toggleUrgentOrder(selectedOrder.pi_number)}
                activeOpacity={0.7}
              >
                <Ionicons
                  name={urgentOrders.has(selectedOrder.pi_number) ? "flag" : "flag-outline"}
                  size={14}
                  color={urgentOrders.has(selectedOrder.pi_number) ? "#EF4444" : "#94A3B8"}
                />
                <Text style={[styles.topBarBtnLabel, urgentOrders.has(selectedOrder.pi_number) && { color: "#EF4444" }]}>
                  Mark Urgent
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.topBarBtn, (filterVisible || search) && styles.topBarBtnSearchActive]}
                onPress={() => {
                  setSearch("");
                  setFilterVisible(!filterVisible);
                }}
                activeOpacity={0.7}
              >
                <Ionicons name="search" size={14} color={filterVisible || search ? "#3B82F6" : "#94A3B8"} />
                <Text style={[styles.topBarBtnLabel, (filterVisible || search) && { color: "#3B82F6" }]}>Search Item</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.topBarBtn}
                onPress={() => handleOpenStockProductionModal(selectedOrder.pi_number)}
                activeOpacity={0.7}
              >
                <Ionicons name="add-circle-outline" size={14} color="#10B981" />
                <Text style={[styles.topBarBtnLabel, { color: "#10B981" }]}>Add New Item</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.topBarBtn}
                onPress={() => handleOpenPaperPlanning(selectedOrder)}
                activeOpacity={0.7}
              >
                <Ionicons name="document-text-outline" size={14} color="#3B82F6" />
                <Text style={[styles.topBarBtnLabel, { color: "#3B82F6" }]}>Paper Planning</Text>
              </TouchableOpacity>
              {selectedOrder.total_produced >= selectedOrder.total_quantity && (
                <TouchableOpacity
                  style={[styles.topBarBtn, styles.topBarBtnReadyActive]}
                  onPress={() => handleSendToReady(selectedOrder)}
                  activeOpacity={0.7}
                >
                  <Ionicons name="checkmark-done" size={14} color="#10B981" />
                  <Text style={[styles.topBarBtnLabel, { color: "#10B981" }]}>Mark Ready</Text>
                </TouchableOpacity>
              )}
            </View>
          </>
        ) : (
          <TouchableOpacity onPress={toggleManualShift} style={styles.topBarShiftBtn} activeOpacity={0.7}>
            <Text style={styles.topBarShiftText}>
              {shiftStats.shift.toUpperCase()} · {shiftStats.dateStr.toUpperCase()}
            </Text>
            <Ionicons name="swap-horizontal" size={12} color="#94A3B8" />
          </TouchableOpacity>
        )}
      </View>

      {/* ── Tab Bar: Home + Order Tabs ── */}
      <View style={styles.tabBarContainer}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabBarScroll}
        >
          {/* Home tab */}
          <TouchableOpacity
            style={[styles.tabHome, !selectedPI && styles.tabHomeActive]}
            onPress={() => {
              LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              setSelectedPI(null);
            }}
            activeOpacity={0.7}
          >
            <Ionicons name="home" size={14} color={!selectedPI ? "#fff" : "#64748B"} />
          </TouchableOpacity>

          {/* Stock Production */}
          <TouchableOpacity
            style={[styles.tabStock, selectedPI === "__STOCK__" && styles.tabHomeActive]}
            onPress={() => {
              LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              setSelectedPI("__STOCK__");
            }}
            activeOpacity={0.7}
          >
            <Ionicons name="cube-outline" size={16} color={selectedPI === "__STOCK__" ? "#fff" : "#8B5CF6"} />
            <Text style={[styles.tabStockText, selectedPI === "__STOCK__" && { color: "#fff" }]}>Stock</Text>
          </TouchableOpacity>

          {/* Filter — all items view */}
          <TouchableOpacity
            style={[styles.tabStock, selectedPI === "__FILTER__" && styles.tabHomeActive]}
            onPress={() => {
              LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              setSelectedPI("__FILTER__");
            }}
            activeOpacity={0.7}
          >
            <Ionicons name="filter" size={14} color={selectedPI === "__FILTER__" ? "#fff" : "#3B82F6"} />
            <Text style={[styles.tabStockText, { color: selectedPI === "__FILTER__" ? "#fff" : "#3B82F6" }]}>Filter</Text>
          </TouchableOpacity>

          {sortedOrderGroups.filter(o => o.status === "Production").map((order) => {
            const isActive = order.pi_number === selectedPI;
            const pct = order.total_quantity > 0
              ? Math.min((order.total_produced / order.total_quantity) * 100, 100)
              : 0;
            const isAllDone = order.total_produced >= order.total_quantity;
            const hasProgress = order.total_produced > 0;
            const isUrgent = urgentOrders.has(order.pi_number);

            return (
              <TouchableOpacity
                key={order.pi_number}
                style={[
                  styles.tab,
                  isActive && styles.tabActive,
                  isAllDone && styles.tabCompleted,
                  isUrgent && styles.tabUrgent,
                ]}
                onPress={() => handleSelectTab(order.pi_number)}
                onLongPress={() => toggleUrgentOrder(order.pi_number)}
                activeOpacity={0.7}
              >
                {/* Urgent badge — angled ribbon */}
                {isUrgent && (
                  <View style={styles.urgentBadge}>
                    <Text style={styles.urgentBadgeText}>!</Text>
                  </View>
                )}
                {order.has_revised_items && (
                  <View style={styles.revisedBadge}>
                    <Text style={styles.revisedBadgeText}>REVISED</Text>
                  </View>
                )}
                <View style={styles.tabTop}>
                  <Text
                    style={[styles.tabPI, isActive && styles.tabPIActive]}
                    numberOfLines={1}
                  >
                    {order.pi_number}
                  </Text>
                  {isAllDone && (
                    <Ionicons name="checkmark-circle" size={11} color="#10B981" />
                  )}
                </View>
                <Text
                  style={[styles.tabParty, isActive && styles.tabPartyActive]}
                  numberOfLines={1}
                >
                  {order.party_name.split(" ").slice(0, 2).join(" ")}
                </Text>
                <View style={styles.tabProgressBar}>
                  <View
                    style={[
                      styles.tabProgressFill,
                      {
                        width: `${pct}%`,
                        backgroundColor: isAllDone ? "#10B981" : hasProgress ? "#F59E0B" : "#E2E8F0",
                      },
                    ]}
                  />
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* ── CONTENT AREA ── */}
      {selectedPI === "__STOCK__" ? (
        /* ── STOCK VIEW: Today's stock production logs ── */
        <FlatList
          data={stockLogs.filter((l) => {
            if (!stockSearch) return true;
            const q = stockSearch.toLowerCase();
            return (
              l.paper1_code.toLowerCase().includes(q) ||
              l.paper2_code.toLowerCase().includes(q) ||
              l.board_category.toLowerCase().includes(q) ||
              l.size.toLowerCase().includes(q)
            );
          })}
          keyExtractor={(item) => item.id.toString()}
          renderItem={({ item: log }) => {
            const isBSL = log.paper1_code === log.paper2_code;
            const isBGrade = log.grade === "C";
            const pressColor = PRESS_COLORS[log.press_number] || PRESS_COLORS[1];
            return (
              <TouchableOpacity
                style={styles.stockLogRow}
                onPress={() => handleEditStockLog(log)}
                activeOpacity={0.7}
              >
                <View style={[styles.stockLogPressBadge, { backgroundColor: pressColor.bg }]}>
                  <Text style={styles.stockLogPressText}>P{log.press_number}</Text>
                </View>
                <View style={styles.stockLogLeft}>
                  <Text style={styles.stockLogPaper} numberOfLines={1}>
                    {isBSL ? `${log.paper1_code} (BSL)` : `${log.paper1_code} / ${log.paper2_code}`}
                  </Text>
                  <Text style={styles.stockLogSpec}>
                    {log.board_category} {log.thickness}mm · {log.size} · {log.finish}
                  </Text>
                  <Text style={styles.stockLogMeta}>
                    {log.shift} · {new Date(log.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </Text>
                </View>
                <View style={[styles.stockLogQty, isBGrade && styles.stockLogQtyBGrade]}>
                  <Text style={styles.stockLogQtyLabel}>{isBGrade ? "B-Grade" : "Good"}</Text>
                  <Text style={styles.stockLogQtyValue}>{log.total}</Text>
                </View>
                <Ionicons name="chevron-forward" size={14} color="#CBD5E1" style={{ marginLeft: 4 }} />
              </TouchableOpacity>
            );
          }}
          style={styles.itemList}
          contentContainerStyle={styles.itemListContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => { fetchDashboardData(); fetchStockLogs(); }} tintColor="#0F172A" />
          }
          ListHeaderComponent={
            filterVisible ? (
              <View style={styles.stockSearchBar}>
                <Ionicons name="search" size={16} color="#94A3B8" />
                <TextInput
                  style={styles.stockSearchInput}
                  placeholder="Search by paper, category, size..."
                  value={stockSearch}
                  onChangeText={setStockSearch}
                  placeholderTextColor="#94A3B8"
                  autoFocus
                />
                {stockSearch.length > 0 && (
                  <TouchableOpacity onPress={() => setStockSearch("")}>
                    <Ionicons name="close-circle" size={18} color="#94A3B8" />
                  </TouchableOpacity>
                )}
              </View>
            ) : null
          }
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Ionicons name="cube-outline" size={48} color="#CBD5E1" />
              <Text style={styles.emptyStateText}>No stock production today</Text>
              <TouchableOpacity
                style={styles.stockEmptyBtn}
                onPress={() => handleOpenStockProductionModal()}
                activeOpacity={0.7}
              >
                <Ionicons name="add-circle" size={18} color="#fff" />
                <Text style={styles.stockEmptyBtnText}>Add First Item</Text>
              </TouchableOpacity>
            </View>
          }
        />
      ) : selectedPI === "__FILTER__" ? (
        /* ── FILTER VIEW: All items across all orders ── */
        <View style={{ flex: 1 }}>
          {/* Filter chip bar */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.gfChipBar}
            contentContainerStyle={styles.gfChipBarContent}
          >
            {/* Status */}
            <TouchableOpacity
              style={[styles.gfChip, gfStatus && styles.gfChipActive]}
              onPress={() => {
                const opts = gfUniqueValues.statuses;
                const next = gfStatus ? opts[(opts.indexOf(gfStatus) + 1) % opts.length] : opts[0];
                setGfStatus(gfStatus === next ? null : next);
              }}
              onLongPress={() => setGfStatus(null)}
            >
              <Text style={[styles.gfChipText, gfStatus && styles.gfChipTextActive]}>
                {gfStatus || "Status"}
              </Text>
            </TouchableOpacity>
            {/* Category */}
            <TouchableOpacity
              style={[styles.gfChip, gfCategory && styles.gfChipActive]}
              onPress={() => {
                const opts = gfUniqueValues.categories;
                const next = gfCategory ? opts[(opts.indexOf(gfCategory) + 1) % opts.length] : opts[0];
                setGfCategory(gfCategory === next ? null : next);
              }}
              onLongPress={() => setGfCategory(null)}
            >
              <Text style={[styles.gfChipText, gfCategory && styles.gfChipTextActive]}>
                {gfCategory || "Category"}
              </Text>
            </TouchableOpacity>
            {/* Grade */}
            <TouchableOpacity
              style={[styles.gfChip, gfGrade && styles.gfChipActive]}
              onPress={() => {
                const opts = gfUniqueValues.grades;
                const next = gfGrade ? opts[(opts.indexOf(gfGrade) + 1) % opts.length] : opts[0];
                setGfGrade(gfGrade === next ? null : next);
              }}
              onLongPress={() => setGfGrade(null)}
            >
              <Text style={[styles.gfChipText, gfGrade && styles.gfChipTextActive]}>
                {gfGrade ? `${gfGrade} Grade` : "Grade"}
              </Text>
            </TouchableOpacity>
            {/* Finish */}
            <TouchableOpacity
              style={[styles.gfChip, gfFinish && styles.gfChipActive]}
              onPress={() => {
                const opts = gfUniqueValues.finishes;
                if (opts.length === 0) return;
                const idx = gfFinish ? opts.indexOf(gfFinish) : -1;
                const next = opts[(idx + 1) % opts.length];
                setGfFinish(gfFinish === next ? null : next);
              }}
              onLongPress={() => setGfFinish(null)}
            >
              <Text style={[styles.gfChipText, gfFinish && styles.gfChipTextActive]}>
                {gfFinish || "Finish"}
              </Text>
            </TouchableOpacity>
            {/* Thickness */}
            <TouchableOpacity
              style={[styles.gfChip, gfThickness && styles.gfChipActive]}
              onPress={() => {
                const opts = gfUniqueValues.thicknesses;
                const next = gfThickness ? opts[(opts.indexOf(gfThickness) + 1) % opts.length] : opts[0];
                setGfThickness(gfThickness === next ? null : next);
              }}
              onLongPress={() => setGfThickness(null)}
            >
              <Text style={[styles.gfChipText, gfThickness && styles.gfChipTextActive]}>
                {gfThickness ? `${gfThickness}mm` : "Thickness"}
              </Text>
            </TouchableOpacity>
            {/* Size */}
            <TouchableOpacity
              style={[styles.gfChip, gfSize && styles.gfChipActive]}
              onPress={() => {
                const opts = gfUniqueValues.sizes;
                const next = gfSize ? opts[(opts.indexOf(gfSize) + 1) % opts.length] : opts[0];
                setGfSize(gfSize === next ? null : next);
              }}
              onLongPress={() => setGfSize(null)}
            >
              <Text style={[styles.gfChipText, gfSize && styles.gfChipTextActive]}>
                {gfSize || "Size"}
              </Text>
            </TouchableOpacity>
            {/* Paper Code */}
            <TouchableOpacity
              style={[styles.gfChip, gfPaperCode && styles.gfChipActive]}
              onPress={() => {
                const opts = gfUniqueValues.paperCodes;
                const next = gfPaperCode ? opts[(opts.indexOf(gfPaperCode) + 1) % opts.length] : opts[0];
                setGfPaperCode(gfPaperCode === next ? null : next);
              }}
              onLongPress={() => setGfPaperCode(null)}
            >
              <Text style={[styles.gfChipText, gfPaperCode && styles.gfChipTextActive]}>
                {gfPaperCode || "Paper"}
              </Text>
            </TouchableOpacity>
            {/* Party Name — opens searchable picker */}
            <TouchableOpacity
              style={[styles.gfChip, gfPartyName && styles.gfChipActive]}
              onPress={() => {
                setPartySearch("");
                setPartyPickerVisible(true);
              }}
              onLongPress={() => setGfPartyName(null)}
            >
              <Text style={[styles.gfChipText, gfPartyName && styles.gfChipTextActive]} numberOfLines={1}>
                {gfPartyName ? gfPartyName.split(" ").slice(0, 2).join(" ") : "Party"}
              </Text>
              <Ionicons
                name="search"
                size={10}
                color={gfPartyName ? "#fff" : "#64748B"}
                style={{ marginLeft: 4 }}
              />
            </TouchableOpacity>
            {/* Clear all */}
            {(gfStatus || gfCategory || gfGrade || gfFinish || gfThickness || gfSize || gfPaperCode || gfPartyName) && (
              <TouchableOpacity
                style={styles.gfChipClear}
                onPress={() => {
                  setGfStatus(null); setGfCategory(null); setGfGrade(null); setGfFinish(null);
                  setGfThickness(null); setGfSize(null); setGfPaperCode(null); setGfPartyName(null);
                }}
              >
                <Ionicons name="close-circle" size={14} color="#EF4444" />
                <Text style={styles.gfChipClearText}>Clear</Text>
              </TouchableOpacity>
            )}
          </ScrollView>

          {/* Results count */}
          <View style={styles.filterResultBar}>
            <Text style={styles.filterResultText}>{gfFilteredItems.length} items</Text>
            <Text style={styles.filterResultText}>Qty: {gfFilteredItems.reduce((s, i) => s + i.quantity, 0)}</Text>
          </View>

          {/* Flat item list with PI column */}
          <FlatList
            data={gfFilteredItems}
            extraData={`${gfStatus}-${gfCategory}-${gfGrade}-${gfFinish}-${gfThickness}-${gfSize}-${gfPaperCode}-${gfPartyName}`}
            keyExtractor={(item) => `gf-${item.id}`}
            renderItem={({ item, index }) => (
              <View style={T.rowWrap}>
                <TouchableOpacity style={T.dataRow} onPress={() => gfToggleExpand(item.id)} activeOpacity={0.7}>
                  <Text style={[T.cell, { width: 22 }, T.cellNum]}>{index + 1}</Text>
                  {/* PI + Party column */}
                  <View style={{ width: 70 }}>
                    <Text style={{ fontSize: 8, fontWeight: "800" as const, color: "#1E293B" }} numberOfLines={1}>{item.pi_number.split("/").pop()}</Text>
                    <Text style={{ fontSize: 7, fontWeight: "500" as const, color: "#64748B", marginTop: 1 }} numberOfLines={1}>{item.party_name.split(" ").slice(0, 2).join(" ")}</Text>
                  </View>
                  <Text style={[T.cell, { width: 40 }, T.cellCategory, item.board_category !== "BAGASSE" && T.hl]} numberOfLines={1}>{item.board_category}</Text>
                  <Text style={[T.cell, { width: 28 }]}>{item.size}</Text>
                  <Text style={[T.cell, { width: 32 }, parseFloat(item.thickness) !== 17 && T.hl]}>{item.thickness}mm</Text>
                  <Text style={[T.cell, { width: 26 }, T.cellBold, item.finish !== "H/G" && T.hl]}>{item.finish}</Text>
                  <Text style={[T.cell, { width: 48 }, T.cellBold, item.grade !== "A" && T.hl]}>{item.grade} Gr</Text>
                  <View style={{ flex: 1, paddingHorizontal: 4 }}>
                    <Text style={{ fontSize: 9, fontWeight: "800" as const, color: "#0F172A" }} numberOfLines={1}>
                      {item.paper1_code === item.paper2_code ? item.paper1_code : `${item.paper1_code}/${item.paper2_code}`}
                    </Text>
                  </View>
                  <TouchableOpacity style={T.qtyWrap} onPress={() => handleItemPress(item)} activeOpacity={0.5}>
                    <Text style={[T.qtyNum, item.produced >= item.quantity && T.qtyDone]}>{item.quantity}</Text>
                    {item.produced > 0 && item.produced < item.quantity && (
                      <Text style={T.qtyLeft}>{item.quantity - item.produced} left</Text>
                    )}
                  </TouchableOpacity>
                </TouchableOpacity>
                {gfExpandedItems.has(item.id) && (
                  <View style={T.expandRow}>
                    <TouchableOpacity style={T.logBtn} onPress={() => handleItemPress(item)}>
                      <Ionicons name="add-circle" size={13} color="#fff" />
                      <Text style={T.logBtnText}>Log</Text>
                    </TouchableOpacity>
                    {item.itemLogs.map((log) => {
                      const isFromStock = log.source === "FROM_STOCK";
                      const isBGrade = log.grade === "C";
                      const pc = PRESS_COLORS[isFromStock ? 0 : log.press_number] || PRESS_COLORS[1];
                      return (
                        <View key={log.id} style={[T.logPill, { backgroundColor: pc.light, borderColor: pc.border }, isBGrade && T.logPillB]}>
                          <View style={[T.logDot, { backgroundColor: isBGrade ? "#F59E0B" : pc.bg }]} />
                          <Text style={[T.logPillLabel, { color: isBGrade ? "#92400E" : pc.bg }]}>{isFromStock ? "STK" : `P${log.press_number}`}</Text>
                          <Text style={T.logPillQty}>{log.total}</Text>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            )}
            style={styles.itemList}
            contentContainerStyle={styles.itemListContent}
            showsVerticalScrollIndicator={false}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={fetchDashboardData} tintColor="#0F172A" />}
            ListEmptyComponent={
              <View style={styles.emptyState}>
                <Ionicons name="filter-outline" size={48} color="#CBD5E1" />
                <Text style={styles.emptyStateText}>No items match filters</Text>
              </View>
            }
          />
        </View>
      ) : !selectedPI ? (
        /* ── HOME VIEW: Dashboard overview ── */
        <ScrollView
          style={styles.homeView}
          contentContainerStyle={styles.homeContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={fetchDashboardData} tintColor="#0F172A" />
          }
        >
          {/* Press stats card */}
          <View style={styles.shiftCard}>
            <View style={styles.pressStatsRow}>
              {[1, 2, 3, 4].map((num) => {
                const pc = PRESS_COLORS[num];
                return (
                  <TouchableOpacity
                    key={num}
                    style={[styles.pressStatCard, { borderColor: pc.border }]}
                    activeOpacity={0.6}
                    onPress={() => navigateToShiftHistory(num)}
                  >
                    <Text style={[styles.pressStatLabel, { color: pc.bg }]}>P{num}</Text>
                    <Text style={styles.pressStatValue}>{(shiftStats as any)[`p${num}`]}</Text>
                  </TouchableOpacity>
                );
              })}
              <TouchableOpacity
                style={styles.pressStatTotal}
                activeOpacity={0.6}
                onPress={() => navigateToShiftHistory()}
              >
                <Text style={styles.pressStatTotalLabel}>TOTAL</Text>
                <Text style={styles.pressStatTotalValue}>{shiftStats.total}</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Overall summary */}
          <View style={styles.summaryCard}>
            <Text style={styles.summaryTitle}>Orders Summary</Text>
            <View style={styles.summaryGrid}>
              <View style={styles.summaryItem}>
                <Text style={styles.summaryValue}>{overallStats.totalOrders}</Text>
                <Text style={styles.summaryLabel}>Orders</Text>
              </View>
              <View style={styles.summaryItem}>
                <Text style={styles.summaryValue}>{overallStats.totalItems}</Text>
                <Text style={styles.summaryLabel}>Items</Text>
              </View>
              <View style={styles.summaryItem}>
                <Text style={[styles.summaryValue, { color: "#10B981" }]}>
                  {overallStats.totalProduced.toLocaleString()}
                </Text>
                <Text style={styles.summaryLabel}>Produced</Text>
              </View>
              <View style={styles.summaryItem}>
                <Text style={[styles.summaryValue, { color: "#F59E0B" }]}>
                  {overallStats.totalPending.toLocaleString()}
                </Text>
                <Text style={styles.summaryLabel}>Pending</Text>
              </View>
            </View>
          </View>

          {/* Order search */}
          <View style={styles.orderSearchBar}>
            <Ionicons name="search" size={16} color="#94A3B8" />
            <TextInput
              style={styles.orderSearchInput}
              placeholder="Search by PI number or party name..."
              value={orderSearch}
              onChangeText={setOrderSearch}
              placeholderTextColor="#94A3B8"
            />
            {orderSearch.length > 0 && (
              <TouchableOpacity onPress={() => setOrderSearch("")}>
                <Ionicons name="close-circle" size={18} color="#94A3B8" />
              </TouchableOpacity>
            )}
          </View>

          {/* Order cards list */}
          {sortedOrderGroups.filter((order) => {
            if (!orderSearch) return true;
            const q = orderSearch.toLowerCase();
            return (
              order.pi_number.toLowerCase().includes(q) ||
              order.party_name.toLowerCase().includes(q)
            );
          }).map((order) => {
            const pct = order.total_quantity > 0
              ? Math.min((order.total_produced / order.total_quantity) * 100, 100)
              : 0;
            return (
              <TouchableOpacity
                key={order.pi_number}
                style={styles.orderCard}
                onPress={() => handleSelectTab(order.pi_number)}
                activeOpacity={0.7}
              >
                <View style={styles.orderCardTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.orderCardPI}>{order.pi_number}</Text>
                    <Text style={styles.orderCardParty} numberOfLines={1}>{order.party_name}</Text>
                  </View>
                  <Text style={styles.orderCardItems}>{order.items.length} items</Text>
                </View>
                <View style={styles.orderCardProgressBar}>
                  <View style={[styles.orderCardProgressFill, { width: `${pct}%` }]} />
                </View>
                <View style={styles.orderCardBottom}>
                  <Text style={styles.orderCardStat}>
                    <Text style={{ color: "#10B981" }}>{order.total_produced}</Text>
                    {" / "}
                    {order.total_quantity}
                  </Text>
                  {order.total_produced >= order.total_quantity && (
                    <Ionicons name="checkmark-circle" size={14} color="#10B981" />
                  )}
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      ) : selectedOrder ? (
        /* ── PI VIEW: full-page item list ── */
        <>
          {/* Search + Filter (toggled by search icon in top bar) */}
          {filterVisible && (
            <View style={styles.searchSection}>
              <View style={styles.searchFilterRow}>
                <View style={styles.searchBox}>
                  <Ionicons name="search" size={14} color="#94A3B8" />
                  <TextInput
                    style={styles.searchInput}
                    placeholder="Search items..."
                    value={search}
                    onChangeText={setSearch}
                    placeholderTextColor="#94A3B8"
                    autoFocus
                  />
                </View>
                <TouchableOpacity
                  style={[styles.filterBtn, hasActiveFilters && styles.filterBtnActive]}
                  onPress={() => {/* cycle through filter groups could go here */}}
                  activeOpacity={0.7}
                >
                  <Ionicons name="filter" size={14} color={hasActiveFilters ? "#fff" : "#64748B"} />
                </TouchableOpacity>
              </View>
              {/* Filter chips inline */}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 6 }}>
                <View style={styles.filterChipsRow}>
                  {filterOptions.categories.map((cat) => (
                    <TouchableOpacity
                      key={cat}
                      style={[styles.filterChip, filterCategory === cat && styles.filterChipActive]}
                      onPress={() => setFilterCategory(filterCategory === cat ? null : cat)}
                    >
                      <Text style={[styles.filterChipText, filterCategory === cat && styles.filterChipTextActive]}>{cat}</Text>
                    </TouchableOpacity>
                  ))}
                  {filterOptions.grades.map((grade) => (
                    <TouchableOpacity
                      key={grade}
                      style={[styles.filterChip, filterGrade === grade && styles.filterChipActive]}
                      onPress={() => setFilterGrade(filterGrade === grade ? null : grade)}
                    >
                      <Text style={[styles.filterChipText, filterGrade === grade && styles.filterChipTextActive]}>{grade}</Text>
                    </TouchableOpacity>
                  ))}
                  {filterOptions.finishes.map((finish) => (
                    <TouchableOpacity
                      key={finish}
                      style={[styles.filterChip, filterFinish === finish && styles.filterChipActive]}
                      onPress={() => setFilterFinish(filterFinish === finish ? null : finish)}
                    >
                      <Text style={[styles.filterChipText, filterFinish === finish && styles.filterChipTextActive]}>{finish}</Text>
                    </TouchableOpacity>
                  ))}
                  {hasActiveFilters && (
                    <TouchableOpacity style={styles.filterChipReset} onPress={resetFilters}>
                      <Ionicons name="close-circle" size={12} color="#EF4444" />
                      <Text style={styles.filterChipResetText}>Reset</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </ScrollView>
            </View>
          )}

          {/* Table header */}
          <View style={T.tableHeader}>
            <Text style={[T.thText, T.colHash]}>#</Text>
            <Text style={[T.thText, T.colCategory]}>Category</Text>
            <Text style={[T.thText, T.colSize]}>Size</Text>
            <Text style={[T.thText, T.colThick]}>Thick</Text>
            <Text style={[T.thText, T.colFinish]}>Fin</Text>
            <Text style={[T.thText, T.colGrade]}>Grade</Text>
            <Text style={[T.thText, T.colPapers]}>Papers</Text>
            <Text style={[T.thText, { width: 80, textAlign: "center" }]}>Stock</Text>
            <Text style={[T.thText, { marginLeft: "auto", paddingRight: 10 }]}>Qty</Text>
          </View>

          {/* Items table */}
          <FlatList
            data={selectedOrder.sortedItems}
            keyExtractor={(item) => item.id.toString()}
            renderItem={({ item, index }) => (
              <ItemRow
                item={item}
                index={index + 1}
                isExpanded={expandedItems.has(item.id)}
                onToggleExpand={() => toggleExpandItem(item.id)}
                onItemPress={handleItemPress}
                onEditItemLog={handleEditLog}
                onAddFromStock={handleOpenStockModal}
                onEditRemark={handleEditRemark}
              />
            )}
            style={styles.itemList}
            contentContainerStyle={styles.itemListContent}
            showsVerticalScrollIndicator={false}
            scrollEventThrottle={16}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={fetchDashboardData} tintColor="#0F172A" />
            }
            ListEmptyComponent={
              <View style={styles.emptyState}>
                <Ionicons name="checkmark-circle" size={48} color="#10B981" />
                <Text style={styles.emptyStateText}>All items filtered out</Text>
              </View>
            }
          />
        </>
      ) : (
        <View style={styles.emptyState}>
          <Ionicons name="albums-outline" size={48} color="#CBD5E1" />
          <Text style={styles.emptyStateText}>No active orders</Text>
        </View>
      )}

      {/* ── Modals ── */}
      <ProductionModal
        visible={productionModalVisible}
        onClose={handleCloseModal}
        onSave={handleSaveProduction}
        onDelete={editingLog ? handleDeleteProduction : undefined}
        selectedItem={selectedItem}
        isSubmitting={isSubmitting}
        initialData={editingLog}
      />
      <ProductionModal
        visible={stockModalVisible}
        onClose={handleCloseStockModal}
        onSave={() => {}}
        onSaveFromStock={handleAddFromStock}
        selectedItem={stockModalItem}
        isSubmitting={isSubmitting}
        isFromStock={true}
      />
      <StockProductionModal
        visible={stockProductionModalVisible}
        onClose={handleCloseStockProductionModal}
        onSave={handleSaveStockProduction}
        onSaveToStock={handleSaveToGeneralStock}
        isSubmitting={isSubmitting}
        piNumber={stockProductionPiNumber}
      />

      {/* ── Remark Edit Modal ── */}
      <RemarkModal
        visible={!!remarkEditItem}
        onClose={() => setRemarkEditItem(null)}
        onSaved={fetchDashboardData}
        item={remarkEditItem}
      />

      {/* ── Paper Planning Modal ── */}
      <PaperPlanningModal
        visible={!!paperPlanningOrder}
        onClose={() => {
          setPaperPlanningOrder(null);
          fetchDashboardData();
        }}
        order={paperPlanningOrder}
      />

      {/* ── Party Picker Modal (searchable) ── */}
      <Modal
        visible={partyPickerVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setPartyPickerVisible(false)}
      >
        <View style={styles.partyPickerOverlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setPartyPickerVisible(false)}
          />
          <View style={styles.partyPickerBox}>
            <View style={styles.partyPickerHeader}>
              <Ionicons name="search" size={16} color="#94A3B8" />
              <TextInput
                style={styles.partyPickerInput}
                placeholder="Search parties..."
                value={partySearch}
                onChangeText={setPartySearch}
                placeholderTextColor="#94A3B8"
                autoFocus
              />
              <TouchableOpacity onPress={() => setPartyPickerVisible(false)}>
                <Ionicons name="close" size={20} color="#64748B" />
              </TouchableOpacity>
            </View>
            {gfPartyName && (
              <TouchableOpacity
                style={styles.partyPickerClear}
                onPress={() => {
                  setGfPartyName(null);
                  setPartyPickerVisible(false);
                }}
              >
                <Ionicons name="close-circle" size={14} color="#EF4444" />
                <Text style={styles.partyPickerClearText}>Clear "{gfPartyName}"</Text>
              </TouchableOpacity>
            )}
            <FlatList
              data={gfUniqueValues.partyNames.filter((p) =>
                p.toLowerCase().includes(partySearch.toLowerCase())
              )}
              keyExtractor={(p) => p}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[
                    styles.partyPickerRow,
                    gfPartyName === item && styles.partyPickerRowActive,
                  ]}
                  onPress={() => {
                    setGfPartyName(item);
                    setPartyPickerVisible(false);
                  }}
                >
                  <Text
                    style={[
                      styles.partyPickerRowText,
                      gfPartyName === item && styles.partyPickerRowTextActive,
                    ]}
                    numberOfLines={2}
                  >
                    {item}
                  </Text>
                  {gfPartyName === item && (
                    <Ionicons name="checkmark" size={16} color="#3B82F6" />
                  )}
                </TouchableOpacity>
              )}
              ListEmptyComponent={
                <Text style={styles.partyPickerEmpty}>No parties match</Text>
              }
            />
          </View>
        </View>
      </Modal>

      {/* ── FAB ── */}
      <TouchableOpacity
        style={styles.menuBtn}
        onPress={() => router.push("/more")}
      >
        <Ionicons name="apps" size={24} color="#fff" />
      </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#0F172A",
  },
  container: {
    flex: 1,
    backgroundColor: "#F8FAFC",
  },

  // Party picker modal
  partyPickerOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    alignItems: "center",
  },
  partyPickerBox: {
    width: "85%",
    maxHeight: "75%",
    backgroundColor: "#fff",
    borderRadius: 12,
    overflow: "hidden",
  },
  partyPickerHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  partyPickerInput: {
    flex: 1,
    fontSize: 13,
    fontWeight: "500",
    color: "#1E293B",
    padding: 0,
  },
  partyPickerClear: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
    backgroundColor: "#FEF2F2",
  },
  partyPickerClearText: { fontSize: 12, fontWeight: "700", color: "#EF4444" },
  partyPickerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#E2E8F0",
  },
  partyPickerRowActive: { backgroundColor: "#EFF6FF" },
  partyPickerRowText: { fontSize: 12, fontWeight: "600", color: "#1E293B", flex: 1 },
  partyPickerRowTextActive: { color: "#3B82F6", fontWeight: "800" },
  partyPickerEmpty: {
    padding: 20,
    textAlign: "center",
    color: "#94A3B8",
    fontStyle: "italic",
    fontSize: 12,
  },

  // ── Top Bar (adapts: Home title vs PI heading) ──
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#0F172A",
    paddingHorizontal: 14,
    paddingTop: 48,
    paddingBottom: 10,
    gap: 10,
  },
  topBarShiftBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(255,255,255,0.08)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  topBarShiftText: {
    fontSize: 9,
    fontWeight: "800",
    color: "#94A3B8",
    letterSpacing: 0.5,
  },
  topBarPILeft: {
    flexShrink: 1,
  },
  topBarPINumber: {
    fontSize: 14,
    fontWeight: "900",
    color: "#fff",
  },
  topBarRevisedBadge: {
    backgroundColor: "#EF4444",
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  topBarRevisedText: {
    fontSize: 12,
    fontWeight: "900",
    color: "#fff",
    letterSpacing: 0.5,
  },
  topBarPIParty: {
    fontSize: 10,
    fontWeight: "500",
    color: "#94A3B8",
    marginTop: 1,
  },
  topBarPIBadges: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 2,
  },
  topBarBadgeDone: {
    fontSize: 16,
    fontWeight: "900",
    color: "#10B981",
  },
  topBarBadgeSep: {
    fontSize: 11,
    fontWeight: "600",
    color: "#64748B",
  },
  topBarBadgeTotal: {
    fontSize: 16,
    fontWeight: "900",
    color: "#fff",
  },
  topBarCenter: {
    flex: 1,
    alignItems: "center",
    gap: 4,
  },
  breakdownContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  breakdownPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "rgba(255,255,255,0.1)",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  breakdownPillDone: {
    backgroundColor: "rgba(16,185,129,0.2)",
  },
  breakdownLabel: {
    fontSize: 8,
    fontWeight: "900",
    color: "#94A3B8",
    letterSpacing: 0.3,
  },
  breakdownValue: {
    fontSize: 8,
    fontWeight: "800",
    color: "#E2E8F0",
  },
  topBarPIActions: {
    flexDirection: "row",
    gap: 6,
  },
  topBarBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  topBarBtnUrgentActive: {
    backgroundColor: "rgba(239,68,68,0.15)",
  },
  topBarBtnSearchActive: {
    backgroundColor: "rgba(59,130,246,0.15)",
  },
  topBarBtnReadyActive: {
    backgroundColor: "rgba(16,185,129,0.2)",
  },
  topBarBtnLabel: {
    fontSize: 10,
    fontWeight: "700",
    color: "#94A3B8",
  },

  // ── Tab Bar ──
  tabBarContainer: {
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  tabBarScroll: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 6,
    alignItems: "center",
  },
  tabHome: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: "#F1F5F9",
    borderWidth: 1.5,
    borderColor: "#E2E8F0",
    alignItems: "center",
    justifyContent: "center",
  },
  tabHomeActive: {
    backgroundColor: "#0F172A",
    borderColor: "#0F172A",
  },
  tab: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: "#F1F5F9",
    borderWidth: 1.5,
    borderColor: "#E2E8F0",
    minWidth: 90,
    maxWidth: 140,
    overflow: "visible",
  },
  tabActive: {
    backgroundColor: "#0F172A",
    borderColor: "#0F172A",
  },
  tabCompleted: {
    borderColor: "#BBF7D0",
  },
  tabUrgent: {
    borderColor: "#FECACA",
  },
  urgentBadge: {
    position: "absolute",
    top: -2,
    right: -2,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: "#EF4444",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 1,
  },
  urgentBadgeText: {
    fontSize: 8,
    fontWeight: "900",
    color: "#fff",
  },
  revisedBadge: {
    position: "absolute",
    top: -6,
    left: 4,
    backgroundColor: "#F97316",
    borderRadius: 3,
    paddingHorizontal: 4,
    paddingVertical: 0,
    zIndex: 1,
  },
  revisedBadgeText: {
    fontSize: 6,
    fontWeight: "900",
    color: "#fff",
    letterSpacing: 0.3,
  },
  tabTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 3,
  },
  tabPI: {
    fontSize: 10,
    fontWeight: "900",
    color: "#0F172A",
    letterSpacing: 0.3,
  },
  tabPIActive: {
    color: "#fff",
  },
  tabParty: {
    fontSize: 8,
    fontWeight: "600",
    color: "#64748B",
    marginTop: 1,
  },
  tabPartyActive: {
    color: "#94A3B8",
  },
  tabProgressBar: {
    height: 2,
    backgroundColor: "#E2E8F0",
    borderRadius: 1,
    overflow: "hidden",
    marginTop: 4,
  },
  tabProgressFill: {
    height: "100%",
    borderRadius: 1,
  },
  tabStock: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: "#F5F3FF",
    borderWidth: 1.5,
    borderColor: "#DDD6FE",
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  tabStockText: {
    fontSize: 7,
    fontWeight: "800",
    color: "#8B5CF6",
  },

  // ── Home View ──
  homeView: {
    flex: 1,
  },
  homeContent: {
    padding: 14,
    gap: 12,
    paddingBottom: 100,
  },
  shiftCard: {
    backgroundColor: "#0F172A",
    borderRadius: 14,
    padding: 14,
  },
  pressStatsRow: {
    flexDirection: "row",
    gap: 8,
  },
  pressStatCard: {
    flex: 1,
    alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.06)",
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  pressStatLabel: {
    fontSize: 9,
    fontWeight: "900",
  },
  pressStatValue: {
    color: "#fff",
    fontSize: 18,
    fontWeight: "900",
    marginTop: 2,
  },
  pressStatTotal: {
    flex: 1,
    alignItems: "center",
    backgroundColor: "rgba(16, 185, 129, 0.12)",
    paddingVertical: 8,
    borderRadius: 8,
  },
  pressStatTotalLabel: {
    color: "#10B981",
    fontSize: 9,
    fontWeight: "900",
  },
  pressStatTotalValue: {
    color: "#10B981",
    fontSize: 18,
    fontWeight: "900",
    marginTop: 2,
  },
  summaryCard: {
    backgroundColor: "#fff",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  summaryTitle: {
    fontSize: 12,
    fontWeight: "800",
    color: "#64748B",
    letterSpacing: 0.3,
    marginBottom: 10,
  },
  summaryGrid: {
    flexDirection: "row",
    gap: 8,
  },
  summaryItem: {
    flex: 1,
    alignItems: "center",
    gap: 2,
  },
  summaryValue: {
    fontSize: 18,
    fontWeight: "900",
    color: "#0F172A",
  },
  summaryLabel: {
    fontSize: 9,
    fontWeight: "700",
    color: "#94A3B8",
    textTransform: "uppercase",
  },
  orderSearchBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#fff",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    marginBottom: 10,
    gap: 8,
  },
  orderSearchInput: {
    flex: 1,
    fontSize: 13,
    fontWeight: "500",
    color: "#1E293B",
    padding: 0,
  },
  orderCard: {
    backgroundColor: "#fff",
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    gap: 8,
  },
  orderCardTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  orderCardPI: {
    fontSize: 13,
    fontWeight: "900",
    color: "#0F172A",
  },
  orderCardParty: {
    fontSize: 11,
    fontWeight: "500",
    color: "#64748B",
    marginTop: 1,
  },
  orderCardItems: {
    fontSize: 10,
    fontWeight: "700",
    color: "#94A3B8",
  },
  orderCardProgressBar: {
    height: 4,
    backgroundColor: "#E2E8F0",
    borderRadius: 2,
    overflow: "hidden",
  },
  orderCardProgressFill: {
    height: "100%",
    borderRadius: 2,
    backgroundColor: "#3B82F6",
  },
  orderCardBottom: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  orderCardStat: {
    fontSize: 12,
    fontWeight: "800",
    color: "#334155",
  },

  // ── Search & Filter ──
  searchSection: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  searchFilterRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  searchBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 10,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  searchInput: {
    flex: 1,
    marginLeft: 6,
    fontSize: 12,
    color: "#1E293B",
    fontWeight: "500",
    padding: 0,
  },
  filterBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    justifyContent: "center",
    alignItems: "center",
  },
  filterBtnActive: {
    backgroundColor: "#3B82F6",
    borderColor: "#3B82F6",
  },
  filterChipsRow: {
    flexDirection: "row",
    gap: 5,
    paddingRight: 12,
  },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  filterChipActive: {
    backgroundColor: "#3B82F6",
    borderColor: "#3B82F6",
  },
  filterChipText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#64748B",
  },
  filterChipTextActive: {
    color: "#fff",
  },
  filterChipReset: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: "#FEF2F2",
  },
  filterChipResetText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#EF4444",
  },

  // ── Item List ──
  itemList: {
    flex: 1,
  },
  itemListContent: {
    paddingBottom: 80,
  },

  // ── Empty State ──
  emptyState: {
    flex: 1,
    padding: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyStateText: {
    marginTop: 12,
    fontSize: 14,
    fontWeight: "600",
    color: "#94A3B8",
  },

  // ── Stock View ──
  stockLogRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#fff",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#E2E8F0",
    gap: 8,
  },
  stockLogPressBadge: {
    width: 28,
    height: 28,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  stockLogPressText: {
    fontSize: 10,
    fontWeight: "900",
    color: "#fff",
  },
  stockLogLeft: {
    flex: 1,
    gap: 2,
  },
  stockLogPaper: {
    fontSize: 12,
    fontWeight: "800",
    color: "#0F172A",
  },
  stockLogSpec: {
    fontSize: 10,
    fontWeight: "600",
    color: "#64748B",
  },
  stockLogMeta: {
    fontSize: 9,
    fontWeight: "500",
    color: "#94A3B8",
  },
  stockLogQty: {
    backgroundColor: "#0F172A",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    alignItems: "center",
    minWidth: 55,
  },
  stockLogQtyBGrade: {
    backgroundColor: "#F59E0B",
  },
  stockLogQtyLabel: {
    fontSize: 7,
    fontWeight: "700",
    color: "#94A3B8",
    textTransform: "uppercase",
  },
  stockLogQtyValue: {
    fontSize: 18,
    fontWeight: "900",
    color: "#fff",
  },
  stockSearchBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F1F5F9",
    margin: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    gap: 8,
  },
  stockSearchInput: {
    flex: 1,
    fontSize: 13,
    fontWeight: "500",
    color: "#1E293B",
    padding: 0,
  },
  stockEmptyBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#10B981",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    marginTop: 16,
  },
  stockEmptyBtnText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#fff",
  },
  topBarBtnAddStock: {
    backgroundColor: "#10B981",
  },
  topBarBtnAddStockLabel: {
    fontSize: 11,
    fontWeight: "800",
    color: "#fff",
  },

  // ── Filter View ──
  gfChipBar: {
    backgroundColor: "#fff",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#E2E8F0",
    maxHeight: 44,
  },
  gfChipBarContent: {
    paddingHorizontal: 8,
    paddingVertical: 8,
    gap: 6,
    flexDirection: "row",
    alignItems: "center",
  },
  gfChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  gfChipActive: {
    backgroundColor: "#1E293B",
    borderColor: "#1E293B",
  },
  gfChipText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#475569",
  },
  gfChipTextActive: {
    color: "#fff",
    fontWeight: "800",
  },
  gfChipClear: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  gfChipClearText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#EF4444",
  },
  filterResultBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 4,
    backgroundColor: "#F8FAFC",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#E2E8F0",
  },
  filterResultText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#64748B",
  },

  // ── FAB ──
  remarkModalOverlay: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  remarkModalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(15,23,42,0.6)",
  },
  remarkModalBox: {
    width: "100%",
    maxWidth: 400,
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 20,
    gap: 14,
    elevation: 10,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 12,
  },
  remarkModalTitle: {
    fontSize: 12,
    fontWeight: "800",
    color: "#64748B",
    letterSpacing: 0.3,
  },
  remarkModalInput: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1.5,
    borderColor: "#E2E8F0",
    borderRadius: 10,
    padding: 12,
    fontSize: 14,
    fontWeight: "500",
    color: "#0F172A",
    minHeight: 60,
    textAlignVertical: "top",
  },
  remarkModalActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 10,
  },
  remarkModalCancel: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: "#F1F5F9",
  },
  remarkModalCancelText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#64748B",
  },
  remarkModalSave: {
    paddingVertical: 8,
    paddingHorizontal: 20,
    borderRadius: 8,
    backgroundColor: "#0F172A",
  },
  remarkModalSaveText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#fff",
  },
  menuBtn: {
    position: "absolute",
    bottom: 20,
    right: 20,
    width: 48,
    height: 48,
    backgroundColor: "#0F172A",
    borderRadius: 24,
    justifyContent: "center",
    alignItems: "center",
    elevation: 8,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },

  // ── Loading ──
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
