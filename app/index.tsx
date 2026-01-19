import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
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
import StockProductionModal from "../components/StockProductionModal";
import { supabase } from "../lib/supabase";

type ProductionEntry = {
  id: number;
  created_at: string;
  press_number: number;
  total: number;
  grade: string;
  shift: string;
  production_date: string;
  board_category: string;
  thickness: string;
  size: string;
  finish: string;
  paper1_code: string;
  paper2_code: string;
  source?: string;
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
  board_free_stock: number;
  board_allocated_stock: number;
};

type OrderGroup = {
  pi_number: string;
  party_name: string;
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

type ItemWithLogs = ProductionItem & { itemLogs: ProductionEntry[] };

// Memoized ItemCard component to prevent re-renders
const ItemCard = React.memo(
  ({
    item,
    isLogsExpanded,
    onItemPress,
    onToggleItemLogs,
    onEditItemLog,
    onAddFromStock,
  }: {
    item: ItemWithLogs;
    isLogsExpanded: boolean;
    onItemPress: (item: ProductionItem) => void;
    onToggleItemLogs: (itemId: number) => void;
    onEditItemLog: (item: ProductionItem, log: ProductionEntry) => void;
    onAddFromStock: (item: ProductionItem) => void;
  }) => {
    // Create stable callbacks that use the item from props
    const handlePress = useCallback(() => {
      onItemPress(item);
    }, [item, onItemPress]);

    const handleToggleLogs = useCallback(() => {
      onToggleItemLogs(item.id);
    }, [item.id, onToggleItemLogs]);

    const handleEditLog = useCallback(
      (log: ProductionEntry) => {
        onEditItemLog(item, log);
      },
      [item, onEditItemLog]
    );

    const handleAddFromStock = useCallback(() => {
      if (item.board_free_stock > 0) {
        onAddFromStock(item);
      }
    }, [item, onAddFromStock]);
    const paperNames =
      item.paper1_code === item.paper2_code
        ? item.paper1_name
        : `${item.paper1_name} / ${item.paper2_name}`;

    const isCompleted = item.produced >= item.quantity;
    const isPartial = item.produced > 0 && item.produced < item.quantity;

    return (
      <TouchableOpacity
        style={itemCardStyles.itemCard}
        onPress={handlePress}
        activeOpacity={0.7}
      >
        {/* Paper Code Swatch */}
        <View style={itemCardStyles.paperCodeSwatch}>
          {item.paper1_code === item.paper2_code ? (
            <View style={itemCardStyles.paperBlock}>
              <Text
                style={itemCardStyles.paperCodeText}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.5}
              >
                {item.paper1_code}{" "}
                <Text style={itemCardStyles.bslText}>(BSL)</Text>
              </Text>
            </View>
          ) : (
            <View style={itemCardStyles.dualPaperBlock}>
              <View style={itemCardStyles.paper1Block}>
                <Text
                  style={itemCardStyles.paperCodeText}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.5}
                >
                  {item.paper1_code}
                </Text>
              </View>
              <View style={itemCardStyles.paperDivider} />
              <View style={itemCardStyles.paper2Block}>
                <Text
                  style={itemCardStyles.paperCodeText}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.5}
                >
                  {item.paper2_code}
                </Text>
              </View>
            </View>
          )}
        </View>

        {/* Paper Names */}
        <Text style={itemCardStyles.paperNamesSubtle} numberOfLines={1}>
          {paperNames}
        </Text>

        {/* Board Details */}
        <View
          style={[
            itemCardStyles.boardDetailsBlock,
            item.board_category !== "BAGASSE" &&
              itemCardStyles.boardDetailsBlockAlert,
          ]}
        >
          <Text
            style={[
              itemCardStyles.boardDetailsValue,
              item.board_category !== "BAGASSE" &&
                itemCardStyles.boardDetailsValueAlert,
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {item.board_category} - {item.thickness}mm - {item.size}
          </Text>
        </View>

        {/* Lamination Grid */}
        <View style={itemCardStyles.laminationGrid}>
          <View
            style={[
              itemCardStyles.laminationBlock,
              (item.grade === "A2" || item.grade === "BLISTER") &&
                itemCardStyles.laminationBlockAlert,
            ]}
          >
            <Text
              style={[
                itemCardStyles.laminationValue,
                (item.grade === "A2" || item.grade === "BLISTER") &&
                  itemCardStyles.laminationValueAlert,
              ]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {item.grade}
            </Text>
            <Text
              style={[
                itemCardStyles.laminationLabel,
                (item.grade === "A2" || item.grade === "BLISTER") &&
                  itemCardStyles.laminationLabelAlert,
              ]}
            >
              GRADE
            </Text>
          </View>
          <View style={itemCardStyles.laminationBlock}>
            <Text
              style={itemCardStyles.laminationValue}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {item.finish}
            </Text>
            <Text style={itemCardStyles.laminationLabel}>FINISH</Text>
          </View>
        </View>

        {/* Production Progress */}
        <View style={itemCardStyles.productionSectionCompact}>
          <View style={itemCardStyles.productionHeader}>
            <Text style={itemCardStyles.productionLabel}>PRODUCTION</Text>
            <Ionicons name="add-circle" size={18} color="#3B82F6" />
          </View>
          <View style={itemCardStyles.productionNumbers}>
            <Text
              style={[
                itemCardStyles.productionDone,
                isCompleted && { color: "#10B981" },
                isPartial && { color: "#FACC15" },
              ]}
            >
              {item.produced.toLocaleString()}
            </Text>
            <Text style={itemCardStyles.productionSlash}>/</Text>
            <Text style={itemCardStyles.productionTotal}>
              {item.quantity.toLocaleString()}
            </Text>
          </View>
          <View style={itemCardStyles.progressBar}>
            <View
              style={[
                itemCardStyles.progressFill,
                {
                  width: `${Math.min(
                    (item.produced / item.quantity) * 100,
                    100
                  )}%`,
                  backgroundColor: isCompleted
                    ? "#10B981"
                    : isPartial
                    ? "#FACC15"
                    : "#EF4444",
                },
              ]}
            />
          </View>

          {/* Board Stock Row */}
          {(item.board_free_stock > 0 || item.board_allocated_stock > 0) && (
            <View style={itemCardStyles.stockRow}>
              {item.board_allocated_stock > 0 && (
                <View style={itemCardStyles.stockBadgeAlloc}>
                  <Text style={itemCardStyles.stockBadgeLabel}>TOTAL</Text>
                  <Text style={itemCardStyles.stockBadgeValueAlloc}>
                    {item.board_allocated_stock + item.board_free_stock}
                  </Text>
                </View>
              )}
              <TouchableOpacity
                style={[
                  itemCardStyles.stockBadgeFree,
                  item.board_free_stock === 0 &&
                    itemCardStyles.stockBadgeDisabled,
                ]}
                onPress={handleAddFromStock}
                disabled={item.board_free_stock === 0}
                activeOpacity={0.7}
              >
                <Text style={itemCardStyles.stockBadgeLabel}>FREE</Text>
                <Text style={itemCardStyles.stockBadgeValueFree}>
                  {item.board_free_stock}
                </Text>
                {item.board_free_stock > 0 && (
                  <Ionicons name="add-circle" size={12} color="#10B981" />
                )}
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* Production Logs */}
        {item.itemLogs.length > 0 && (
          <View style={itemCardStyles.logsExpandableSection}>
            <TouchableOpacity
              style={itemCardStyles.logsToggle}
              onPress={handleToggleLogs}
              activeOpacity={0.7}
            >
              <Text style={itemCardStyles.logsToggleText}>
                LOGS ({item.itemLogs.length})
              </Text>
              <Ionicons
                name={isLogsExpanded ? "chevron-up" : "chevron-down"}
                size={16}
                color="#3B82F6"
              />
            </TouchableOpacity>

            {isLogsExpanded && (
              <ScrollView
                horizontal={true}
                showsHorizontalScrollIndicator={true}
                scrollEnabled={true}
                nestedScrollEnabled={true}
                style={itemCardStyles.logsScrollView}
              >
                <View style={itemCardStyles.logsContentRow}>
                  {item.itemLogs.map((log) => {
                    const formattedDate = new Date(
                      log.production_date
                    ).toLocaleDateString("en-GB", {
                      day: "2-digit",
                      month: "short",
                    });
                    const isFromStock = log.source === "FROM_STOCK";
                    return (
                      <TouchableOpacity
                        key={log.id}
                        style={[
                          itemCardStyles.logBadgeSmall,
                          log.grade === "C" && itemCardStyles.logBadgeBGrade,
                          isFromStock && itemCardStyles.logBadgeStock,
                        ]}
                        onPress={() => handleEditLog(log)}
                        activeOpacity={0.7}
                      >
                        <View
                          style={[
                            itemCardStyles.logHeaderSmall,
                            log.grade === "C" && itemCardStyles.logHeaderBGrade,
                            isFromStock && itemCardStyles.logHeaderStock,
                          ]}
                        >
                          <Text style={itemCardStyles.logHeaderTextSmall}>
                            {isFromStock ? "STK" : `P${log.press_number}`}
                          </Text>
                        </View>
                        <View style={itemCardStyles.logBodySmall}>
                          <Text style={itemCardStyles.logQtySmall}>
                            {log.total}
                          </Text>
                        </View>
                        <View style={itemCardStyles.logFooterSmall}>
                          <Text style={itemCardStyles.logDateText}>
                            {formattedDate}
                          </Text>
                          <Text style={itemCardStyles.logShiftText}>
                            {log.shift}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>
            )}
          </View>
        )}
      </TouchableOpacity>
    );
  }
);

// Styles for ItemCard - defined outside component to avoid recreation
const itemCardStyles = StyleSheet.create({
  itemCard: {
    width: 235,
    backgroundColor: "#F8FAFC",
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  paperCodeSwatch: { marginBottom: 8 },
  paperBlock: {
    backgroundColor: "#0F172A",
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    height: 44,
    justifyContent: "center",
    alignItems: "center",
  },
  dualPaperBlock: {
    flexDirection: "row",
    borderRadius: 10,
    overflow: "hidden",
    height: 44,
  },
  paper1Block: {
    flex: 1,
    backgroundColor: "#1E293B",
    justifyContent: "center",
    alignItems: "center",
  },
  paperDivider: { width: 2, backgroundColor: "#fff" },
  paper2Block: {
    flex: 1,
    backgroundColor: "#334155",
    justifyContent: "center",
    alignItems: "center",
  },
  paperCodeText: {
    fontSize: 16,
    fontWeight: "900",
    color: "#fff",
    letterSpacing: 0.5,
  },
  bslText: { fontSize: 12, fontWeight: "700", color: "#94A3B8" },
  paperNamesSubtle: {
    fontSize: 9,
    fontWeight: "500",
    color: "#94A3B8",
    marginBottom: 10,
    textAlign: "center",
  },
  boardDetailsBlock: {
    backgroundColor: "#F8FAFC",
    borderRadius: 10,
    padding: 8,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  boardDetailsBlockAlert: {
    backgroundColor: "#FFF7ED",
    borderColor: "#F97316",
    borderWidth: 2,
  },
  boardDetailsValue: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0F172A",
    lineHeight: 16,
    textAlign: "center",
  },
  boardDetailsValueAlert: {
    color: "#EA580C",
  },
  laminationGrid: { flexDirection: "row", gap: 8, marginBottom: 8 },
  laminationBlock: {
    flex: 1,
    backgroundColor: "#F8FAFC",
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 8,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    minHeight: 50,
    justifyContent: "center",
  },
  laminationValue: {
    fontSize: 13,
    fontWeight: "900",
    color: "#0F172A",
    lineHeight: 14,
    marginBottom: 4,
  },
  laminationLabel: {
    fontSize: 7,
    fontWeight: "700",
    color: "#64748B",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  // Alert styles for A2 and BLISTER grades
  laminationBlockAlert: {
    backgroundColor: "#FEE2E2",
    borderColor: "#EF4444",
    borderWidth: 2,
  },
  laminationValueAlert: {
    color: "#DC2626",
  },
  laminationLabelAlert: {
    color: "#DC2626",
  },
  productionSectionCompact: {
    backgroundColor: "#F8FAFC",
    borderRadius: 10,
    padding: 8,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  productionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  productionLabel: {
    fontSize: 7,
    fontWeight: "900",
    color: "#64748B",
    letterSpacing: 0.8,
  },
  productionNumbers: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "center",
    marginBottom: 4,
  },
  productionDone: { fontSize: 20, fontWeight: "900", color: "#0F172A" },
  productionSlash: {
    fontSize: 16,
    fontWeight: "700",
    color: "#94A3B8",
    marginHorizontal: 3,
  },
  productionTotal: { fontSize: 16, fontWeight: "700", color: "#64748B" },
  progressBar: {
    height: 5,
    backgroundColor: "#E2E8F0",
    borderRadius: 3,
    overflow: "hidden",
  },
  progressFill: { height: "100%", borderRadius: 3 },
  stockRow: {
    flexDirection: "row",
    gap: 6,
    marginTop: 8,
  },
  stockBadgeAlloc: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    backgroundColor: "#F1F5F9",
    borderRadius: 6,
    paddingVertical: 4,
    paddingHorizontal: 6,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  stockBadgeFree: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    backgroundColor: "#F0FDF4",
    borderRadius: 6,
    paddingVertical: 4,
    paddingHorizontal: 6,
    borderWidth: 1,
    borderColor: "#BBF7D0",
  },
  stockBadgeDisabled: {
    backgroundColor: "#F8FAFC",
    borderColor: "#E2E8F0",
  },
  stockBadgeLabel: {
    fontSize: 7,
    fontWeight: "800",
    color: "#64748B",
    letterSpacing: 0.3,
  },
  stockBadgeValueAlloc: {
    fontSize: 11,
    fontWeight: "900",
    color: "#64748B",
  },
  stockBadgeValueFree: {
    fontSize: 11,
    fontWeight: "900",
    color: "#10B981",
  },
  logsExpandableSection: {
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    paddingTop: 8,
  },
  logsToggle: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: "#3B82F6",
  },
  logsToggleText: {
    fontSize: 9,
    fontWeight: "900",
    color: "#3B82F6",
    letterSpacing: 0.8,
  },
  logsScrollView: { maxHeight: 80 },
  logsContentRow: {
    flexDirection: "row",
    gap: 6,
    paddingRight: 8,
    paddingBottom: 4,
  },
  logBadgeSmall: {
    width: 55,
    borderRadius: 6,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#3B82F6",
    backgroundColor: "#fff",
  },
  logBadgeBGrade: { borderColor: "#F59E0B" },
  logBadgeStock: { borderColor: "#8B5CF6" },
  logHeaderSmall: {
    backgroundColor: "#3B82F6",
    paddingVertical: 2,
    paddingHorizontal: 4,
  },
  logHeaderBGrade: { backgroundColor: "#F59E0B" },
  logHeaderStock: { backgroundColor: "#8B5CF6" },
  logHeaderTextSmall: {
    color: "#fff",
    fontSize: 8,
    fontWeight: "900",
    textAlign: "center",
  },
  logBodySmall: {
    paddingVertical: 4,
    alignItems: "center",
    backgroundColor: "#fff",
  },
  logQtySmall: { fontSize: 14, fontWeight: "900", color: "#0F172A" },
  logFooterSmall: {
    backgroundColor: "#F8FAFC",
    paddingVertical: 2,
    paddingHorizontal: 2,
  },
  logDateText: {
    color: "#0F172A",
    fontSize: 7,
    fontWeight: "800",
    textAlign: "center",
    lineHeight: 8,
  },
  logShiftText: {
    color: "#64748B",
    fontSize: 5.5,
    fontWeight: "700",
    textAlign: "center",
    textTransform: "uppercase",
    lineHeight: 7,
  },
});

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
  const [expandedOrders, setExpandedOrders] = useState<Set<string>>(new Set());
  const [expandedItemLogs, setExpandedItemLogs] = useState<Set<number>>(
    new Set()
  );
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
  const [headerCollapsed, setHeaderCollapsed] = useState(false);
  const headerHeight = React.useRef(new Animated.Value(1)).current;

  // Filter states
  const [filterVisible, setFilterVisible] = useState(false);
  const [filterCategory, setFilterCategory] = useState<string | null>(null);
  const [filterGrade, setFilterGrade] = useState<string | null>(null);
  const [filterFinish, setFilterFinish] = useState<string | null>(null);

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
        // Must match grade exactly (A vs A2 are different items)
        const produced = logs
          .filter(
            (l) =>
              l.pi_number === item.pi_number &&
              l.board_category === item.board_category &&
              parseFloat(l.thickness) === parseFloat(item.thickness) &&
              l.size === item.size &&
              l.finish === item.finish &&
              l.grade === item.grade && // Match grade exactly
              l.paper1_code === item.paper1_code &&
              l.paper2_code === item.paper2_code
          )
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
          paper2_code: item.paper2_code,
          paper2_name: paper2Stock?.paper_name || item.paper2_code,
          quantity: item.quantity,
          produced: produced,
          pending: pending,
          paper1_allocated_stock: paper1Stock?.ac_room_stock || 0,
          paper1_free_stock: paper1Stock?.paper_stock || 0,
          paper2_allocated_stock: paper2Stock?.ac_room_stock || 0,
          paper2_free_stock: paper2Stock?.paper_stock || 0,
          board_free_stock: boardStockInfo.free,
          board_allocated_stock: boardStockInfo.allocated,
        };

        if (!orderMap.has(item.pi_number)) {
          orderMap.set(item.pi_number, {
            pi_number: item.pi_number,
            party_name: partyName,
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
          });
        }

        const order = orderMap.get(item.pi_number)!;
        order.items.push(productionItem);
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

  const handleSaveProduction = useCallback(
    async (data: { pressNo: number; prodQty: string; bGradeQty: string }) => {
      if (!selectedItem) return;

      // Use cached shift details from shiftStats - no async call needed
      const { shift, fullDate } = shiftStats;
      if (!shift || !fullDate) return;

      // Store pi_number before clearing state
      const piNumber = selectedItem.pi_number;
      const isEditing = !!editingLog;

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
        fetchProductionLogs(piNumber);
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

              // After deleting the production log, check if this pi_item has any remaining production logs
              // If not, delete the pi_item entry (for extra items that were added dynamically)
              const { data: remainingLogs } = await supabase
                .from("det_production_data_duplicate")
                .select("id")
                .eq("pi_number", selectedItem.pi_number)
                .eq("board_category", selectedItem.board_category)
                .eq("thickness", selectedItem.thickness)
                .eq("size", selectedItem.size)
                .eq("finish", selectedItem.finish)
                .eq("paper1_code", selectedItem.paper1_code)
                .eq("paper2_code", selectedItem.paper2_code)
                .limit(1);

              // If no production logs remain, check if this is an extra item that should be deleted
              if (!remainingLogs || remainingLogs.length === 0) {
                // Only delete the pi_item if it was marked as an extra item (is_extra = true)
                // Original order items must NEVER be deleted
                const { data: piItem } = await supabase
                  .from("pi_items")
                  .select("id, is_extra")
                  .eq("pi_number", selectedItem.pi_number)
                  .eq("board_category", selectedItem.board_category)
                  .eq("thickness", selectedItem.thickness)
                  .eq("size", selectedItem.size)
                  .eq("finish", selectedItem.finish)
                  .eq("grade", selectedItem.grade)
                  .eq("paper1_code", selectedItem.paper1_code)
                  .eq("paper2_code", selectedItem.paper2_code)
                  .maybeSingle();

                // ONLY delete if is_extra is explicitly true - never delete original order items
                if (piItem && piItem.is_extra === true) {
                  await supabase.from("pi_items").delete().eq("id", piItem.id);
                }
              }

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
  }, [editingLog, selectedItem]);

  const toggleOrderExpansion = useCallback(
    (piNumber: string) => {
      setExpandedOrders((prev) => {
        const newExpanded = new Set(prev);
        if (newExpanded.has(piNumber)) {
          newExpanded.delete(piNumber);
        } else {
          newExpanded.add(piNumber);
          // Fetch logs if not already loaded
          if (!productionLogs[piNumber]) {
            fetchProductionLogs(piNumber);
          }
        }
        return newExpanded;
      });
    },
    [productionLogs]
  );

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

    orderGroups.forEach((group) => {
      group.items.forEach((item) => {
        categories.add(item.board_category);
        grades.add(item.grade);
        finishes.add(item.finish);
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

  const handleItemPress = useCallback((item: ProductionItem) => {
    // Set item and show modal simultaneously - no delays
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

  const handleOpenStockModal = useCallback((item: ProductionItem) => {
    setStockModalItem(item);
    setStockModalVisible(true);
  }, []);

  const handleCloseStockModal = useCallback(() => {
    setStockModalVisible(false);
    setStockModalItem(null);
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

  const toggleItemLogs = useCallback((itemId: number) => {
    setExpandedItemLogs((prev) => {
      const newExpanded = new Set(prev);
      if (newExpanded.has(itemId)) {
        newExpanded.delete(itemId);
      } else {
        newExpanded.add(itemId);
      }
      return newExpanded;
    });
  }, []);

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

          // Only create new pi_item if it doesn't already exist
          if (!existingItem) {
            const { error: itemError } = await supabase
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
                quantity: totalQty, // Set initial quantity as what's being produced
                is_extra: true, // Mark as extra item so it can be safely deleted if logs are removed
              });

            if (itemError) throw itemError;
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
      } catch (error) {
        console.error("Error saving stock production:", error);
        Alert.alert("Error", "Failed to save. Please try again.");
        setIsSubmitting(false);
      }
    },
    [shiftStats, stockProductionPiNumber]
  );

  // Send order to paper planning
  const handleSendToPaperPlanning = useCallback(async (order: OrderGroup) => {
    // Get all pending items for this order
    const pendingItems = order.items.filter((item) => item.pending > 0);

    if (pendingItems.length === 0) {
      Alert.alert("No Pending Items", "All items in this order are completed.");
      return;
    }

    Alert.alert(
      "Send to Paper Planning",
      `Add all ${pendingItems.length} pending items for ${order.pi_number} to paper planning queue?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Send All",
          onPress: async () => {
            try {
              // Get max priority index
              const { data: maxData } = await supabase
                .from("paper_production_plan")
                .select("priority_index")
                .order("priority_index", { ascending: false })
                .limit(1);

              let maxPriority = maxData?.[0]?.priority_index || 0;

              // Prepare inserts for each paper requirement
              const inserts: any[] = [];

              pendingItems.forEach((item) => {
                const codes =
                  item.paper1_code === item.paper2_code
                    ? [{ code: item.paper1_code, mult: 2 }]
                    : [
                        { code: item.paper1_code, mult: 1 },
                        { code: item.paper2_code, mult: 1 },
                      ];

                codes.forEach((p) => {
                  if (!p.code || p.code === "-") return;

                  const sheets = item.pending * p.mult;
                  maxPriority++;

                  inserts.push({
                    pi_number: item.pi_number,
                    paper_code: p.code,
                    board_specs: {
                      pi_item_id: item.id,
                      party_name: item.party_name,
                      board_category: item.board_category,
                      thickness: item.thickness,
                      size: item.size,
                      finish: item.finish,
                      paper1_code: item.paper1_code,
                      paper2_code: item.paper2_code,
                    },
                    sheets_requested: sheets,
                    priority_index: maxPriority,
                    status: "planned",
                  });
                });
              });

              if (inserts.length === 0) {
                Alert.alert("Error", "No paper requirements found.");
                return;
              }

              const { error } = await supabase
                .from("paper_production_plan")
                .insert(inserts);

              if (error) throw error;

              Alert.alert(
                "Success",
                `Added ${inserts.length} paper requirements to planning queue!`
              );
            } catch (error) {
              console.error("Error sending to paper planning:", error);
              Alert.alert("Error", "Failed to send to paper planning.");
            }
          },
        },
      ]
    );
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

  // Use ref to track scroll position without causing re-renders
  const lastScrollY = useRef(0);

  const handleScroll = useCallback(
    (event: any) => {
      const currentScrollY = event.nativeEvent.contentOffset.y;

      // Only update if there's a significant change to reduce animation calls
      if (Math.abs(currentScrollY - lastScrollY.current) < 5) return;
      lastScrollY.current = currentScrollY;

      // Collapse header when scrolling down past 30px with smooth animation
      if (currentScrollY > 30 && !headerCollapsed) {
        setHeaderCollapsed(true);
        Animated.timing(headerHeight, {
          toValue: 0,
          duration: 200,
          useNativeDriver: false,
        }).start();
      } else if (currentScrollY <= 30 && headerCollapsed) {
        setHeaderCollapsed(false);
        Animated.timing(headerHeight, {
          toValue: 1,
          duration: 200,
          useNativeDriver: false,
        }).start();
      }
    },
    [headerCollapsed, headerHeight]
  );

  // Memoize sorted items and pre-compute logs for each item to avoid filtering on every render
  const sortedOrderGroups = useMemo(() => {
    return filteredOrderGroups.map((order) => ({
      ...order,
      sortedItems: order.items
        .sort((a, b) => {
          const aComplete = a.produced >= a.quantity;
          const bComplete = b.produced >= b.quantity;
          if (aComplete && !bComplete) return 1;
          if (!aComplete && bComplete) return -1;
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
  }, [filteredOrderGroups, productionLogs]);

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
      <Animated.View
        style={[
          styles.topStatsContainer,
          {
            maxHeight: headerHeight.interpolate({
              inputRange: [0, 1],
              outputRange: [0, 500],
            }),
            opacity: headerHeight,
            paddingTop: headerHeight.interpolate({
              inputRange: [0, 1],
              outputRange: [0, 16],
            }),
            paddingBottom: headerHeight.interpolate({
              inputRange: [0, 1],
              outputRange: [0, 20],
            }),
            overflow: "hidden",
          },
        ]}
      >
        <Animated.View
          style={[
            styles.mainStats,
            {
              opacity: headerHeight,
              transform: [
                {
                  translateY: headerHeight.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-10, 0],
                  }),
                },
              ],
            },
          ]}
        >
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
        </Animated.View>
      </Animated.View>

      <ScrollView
        style={styles.scrollView}
        showsVerticalScrollIndicator={false}
        onScroll={handleScroll}
        scrollEventThrottle={16}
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
            <View style={styles.searchFilterRow}>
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
              <TouchableOpacity
                style={[
                  styles.filterBtn,
                  hasActiveFilters && styles.filterBtnActive,
                ]}
                onPress={() => setFilterVisible(!filterVisible)}
                activeOpacity={0.7}
              >
                <Ionicons
                  name="filter"
                  size={16}
                  color={hasActiveFilters ? "#fff" : "#64748B"}
                />
                {hasActiveFilters && (
                  <View style={styles.filterBadge}>
                    <Text style={styles.filterBadgeText}>
                      {(filterCategory ? 1 : 0) +
                        (filterGrade ? 1 : 0) +
                        (filterFinish ? 1 : 0)}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            </View>
          </View>

          {/* Filter Dropdown */}
          {filterVisible && (
            <View style={styles.filterDropdown}>
              {/* Board Category Filter */}
              <View style={styles.filterGroup}>
                <Text style={styles.filterGroupLabel}>BOARD CATEGORY</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.filterChipsRow}
                >
                  {filterOptions.categories.map((cat) => (
                    <TouchableOpacity
                      key={cat}
                      style={[
                        styles.filterChip,
                        filterCategory === cat && styles.filterChipActive,
                      ]}
                      onPress={() =>
                        setFilterCategory(filterCategory === cat ? null : cat)
                      }
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.filterChipText,
                          filterCategory === cat && styles.filterChipTextActive,
                        ]}
                      >
                        {cat}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>

              {/* Grade Filter */}
              <View style={styles.filterGroup}>
                <Text style={styles.filterGroupLabel}>GRADE</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.filterChipsRow}
                >
                  {filterOptions.grades.map((grade) => (
                    <TouchableOpacity
                      key={grade}
                      style={[
                        styles.filterChip,
                        filterGrade === grade && styles.filterChipActive,
                      ]}
                      onPress={() =>
                        setFilterGrade(filterGrade === grade ? null : grade)
                      }
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.filterChipText,
                          filterGrade === grade && styles.filterChipTextActive,
                        ]}
                      >
                        {grade}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>

              {/* Finish Filter */}
              <View style={styles.filterGroup}>
                <Text style={styles.filterGroupLabel}>FINISH</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.filterChipsRow}
                >
                  {filterOptions.finishes.map((finish) => (
                    <TouchableOpacity
                      key={finish}
                      style={[
                        styles.filterChip,
                        filterFinish === finish && styles.filterChipActive,
                      ]}
                      onPress={() =>
                        setFilterFinish(filterFinish === finish ? null : finish)
                      }
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.filterChipText,
                          filterFinish === finish && styles.filterChipTextActive,
                        ]}
                      >
                        {finish}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>

              {/* Reset Button */}
              {hasActiveFilters && (
                <TouchableOpacity
                  style={styles.resetFilterBtn}
                  onPress={resetFilters}
                  activeOpacity={0.7}
                >
                  <Ionicons name="refresh" size={14} color="#EF4444" />
                  <Text style={styles.resetFilterText}>Reset All Filters</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>

        {/* Order Groups with Items */}
        <View style={styles.ordersSection}>
          {sortedOrderGroups.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="checkmark-circle" size={48} color="#10B981" />
              <Text style={styles.emptyStateText}>
                {search ? "No results found" : "All orders completed!"}
              </Text>
            </View>
          ) : (
            sortedOrderGroups.map((order) => {
              return (
                <View key={order.pi_number} style={styles.orderCard}>
                  {/* Order Header - Compact Horizontal Layout */}
                  <View style={styles.orderHeader}>
                    <View style={styles.orderHeaderRow}>
                      {/* Left: PI Number + Party Name (horizontal) */}
                      <View style={styles.orderIdentity}>
                        <View style={styles.piNumberBadge}>
                          <Text style={styles.piNumberText}>
                            {order.pi_number}
                          </Text>
                        </View>
                        <Text style={styles.partyNameText} numberOfLines={1}>
                          {order.party_name.split(" ").slice(0, 3).join(" ")}
                        </Text>
                      </View>

                      {/* Center: Totals + Category Progress (Horizontal) */}
                      <View style={styles.progressCenter}>
                        {/* Total Count */}
                        <View style={styles.totalBlock}>
                          <Text style={styles.totalDone}>
                            {order.total_produced.toLocaleString()}
                          </Text>
                          <Text style={styles.totalSlash}>/</Text>
                          <Text style={styles.totalQty}>
                            {order.total_quantity.toLocaleString()}
                          </Text>
                        </View>

                        {/* Category Mini Bars with Quantities */}
                        <View style={styles.categoryBarsRow}>
                          {/* Bagasse */}
                          {order.bagasse_quantity > 0 && (
                            <View style={styles.categoryMiniBlock}>
                              <Text style={styles.categoryMiniLabel}>
                                BAGGASE
                              </Text>
                              <Text style={styles.categoryMiniQty}>
                                {order.bagasse_produced}/
                                {order.bagasse_quantity}
                              </Text>
                            </View>
                          )}

                          {/* Non-Bagasse */}
                          {order.non_bagasse_quantity > 0 && (
                            <View style={styles.categoryMiniBlock}>
                              <Text
                                style={[
                                  styles.categoryMiniLabel,
                                  styles.categoryMiniLabelAlert,
                                ]}
                              >
                                MDF
                              </Text>

                              <Text
                                style={[
                                  styles.categoryMiniQty,
                                  styles.categoryMiniQtyAlert,
                                ]}
                              >
                                {order.non_bagasse_produced}/
                                {order.non_bagasse_quantity}
                              </Text>
                            </View>
                          )}
                        </View>
                      </View>

                      {/* Right: Action Buttons (Horizontal) */}
                      <View style={styles.orderRight}>
                        {/* Add Extra Item Button */}
                        <TouchableOpacity
                          style={styles.actionBtnGreen}
                          onPress={() =>
                            handleOpenStockProductionModal(order.pi_number)
                          }
                          activeOpacity={0.7}
                        >
                          <Ionicons name="add" size={14} color="#fff" />
                          <Text style={styles.actionBtnText}>
                            Add Extra Item
                          </Text>
                        </TouchableOpacity>

                        {/* Paper Planning Button */}
                        {order.papers_in_planning ? (
                          <View style={styles.actionBtnDisabled}>
                            <Ionicons
                              name="checkmark-circle"
                              size={12}
                              color="#94A3B8"
                            />
                            <Text style={styles.actionBtnTextDisabled}>
                              Paper Plan Given
                            </Text>
                          </View>
                        ) : order.total_pending > 0 ? (
                          <TouchableOpacity
                            style={styles.actionBtnBlue}
                            onPress={() => handleSendToPaperPlanning(order)}
                            activeOpacity={0.7}
                          >
                            <Ionicons
                              name="document-text"
                              size={12}
                              color="#fff"
                            />
                            <Text style={styles.actionBtnText}>
                              Give Paper Plan
                            </Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    </View>
                  </View>

                  {/* Items Horizontal Scroll */}
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.itemsList}
                  >
                    {order.sortedItems.map((item) => (
                      <ItemCard
                        key={item.id}
                        item={item}
                        isLogsExpanded={expandedItemLogs.has(item.id)}
                        onItemPress={handleItemPress}
                        onToggleItemLogs={toggleItemLogs}
                        onEditItemLog={handleEditLog}
                        onAddFromStock={handleOpenStockModal}
                      />
                    ))}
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
        onClose={handleCloseModal}
        onSave={handleSaveProduction}
        onDelete={editingLog ? handleDeleteProduction : undefined}
        selectedItem={selectedItem}
        isSubmitting={isSubmitting}
        initialData={editingLog}
      />

      {/* Stock Modal */}
      <ProductionModal
        visible={stockModalVisible}
        onClose={handleCloseStockModal}
        onSave={() => {}}
        onSaveFromStock={handleAddFromStock}
        selectedItem={stockModalItem}
        isSubmitting={isSubmitting}
        isFromStock={true}
      />

      {/* Stock Production Modal (for Stock or Extra Item) */}
      <StockProductionModal
        visible={stockProductionModalVisible}
        onClose={handleCloseStockProductionModal}
        onSave={handleSaveStockProduction}
        isSubmitting={isSubmitting}
        piNumber={stockProductionPiNumber}
      />

      {/* Floating Action Buttons */}
      <View style={styles.fabContainer}>
        {/* Stock Production Button */}
        <TouchableOpacity
          style={styles.stockBtn}
          onPress={() => handleOpenStockProductionModal()}
        >
          <Ionicons name="cube-outline" size={20} color="#fff" />
        </TouchableOpacity>

        {/* Menu Button */}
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
  searchFilterRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  filterBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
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
  filterBadge: {
    position: "absolute",
    top: -4,
    right: -4,
    backgroundColor: "#EF4444",
    width: 16,
    height: 16,
    borderRadius: 8,
    justifyContent: "center",
    alignItems: "center",
  },
  filterBadgeText: {
    color: "#fff",
    fontSize: 9,
    fontWeight: "900",
  },
  filterDropdown: {
    backgroundColor: "#fff",
    borderRadius: 12,
    padding: 12,
    marginTop: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    gap: 12,
  },
  filterGroup: {
    gap: 6,
  },
  filterGroupLabel: {
    fontSize: 9,
    fontWeight: "800",
    color: "#64748B",
    letterSpacing: 0.5,
  },
  filterChipsRow: {
    flexDirection: "row",
    gap: 6,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  filterChipActive: {
    backgroundColor: "#3B82F6",
    borderColor: "#3B82F6",
  },
  filterChipText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#64748B",
  },
  filterChipTextActive: {
    color: "#fff",
  },
  resetFilterBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  resetFilterText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#EF4444",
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
    padding: 0,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  // Order Header with Category Progress
  orderHeader: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  orderHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  orderIdentity: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  piNumberBadge: {
    backgroundColor: "#0F172A",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
    alignSelf: "flex-start",
  },
  piNumberText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.3,
  },
  partyNameText: {
    fontSize: 10,
    fontWeight: "600",
    color: "#64748B",
  },
  // Center: Category Progress (horizontal layout)
  progressCenter: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  totalProgressRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  totalProgressLabel: {
    fontSize: 8,
    fontWeight: "900",
    color: "#64748B",
    width: 32,
  },
  totalProgressDone: {
    fontSize: 13,
    fontWeight: "900",
    color: "#10B981",
  },
  totalProgressSlash: {
    fontSize: 10,
    fontWeight: "700",
    color: "#94A3B8",
  },
  totalProgressQty: {
    fontSize: 11,
    fontWeight: "700",
    color: "#64748B",
  },
  categoryProgressRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  categoryLabel: {
    fontSize: 7,
    fontWeight: "900",
    color: "#22C55E",
    width: 32,
  },
  categoryLabelAlert: {
    color: "#F97316",
  },
  categoryProgressBar: {
    flex: 1,
    height: 6,
    backgroundColor: "#DCFCE7",
    borderRadius: 3,
    overflow: "hidden",
  },
  categoryProgressBarAlert: {
    backgroundColor: "#FFEDD5",
  },
  categoryProgressFill: {
    height: "100%",
    borderRadius: 3,
  },
  categoryCount: {
    fontSize: 9,
    fontWeight: "700",
    color: "#22C55E",
    minWidth: 40,
    textAlign: "right",
  },
  categoryCountAlert: {
    color: "#F97316",
  },
  orderRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  // Horizontal total block
  totalBlock: {
    flexDirection: "row",
    alignItems: "baseline",
  },
  totalDone: {
    fontSize: 14,
    fontWeight: "900",
    color: "#10B981",
  },
  totalSlash: {
    fontSize: 11,
    fontWeight: "700",
    color: "#94A3B8",
    marginHorizontal: 2,
  },
  totalQty: {
    fontSize: 12,
    fontWeight: "700",
    color: "#64748B",
  },
  // Category mini bars (horizontal row)
  categoryBarsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  categoryMiniBlock: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  categoryMiniLabel: {
    fontSize: 7,
    fontWeight: "900",
    color: "#22C55E",
  },
  categoryMiniLabelAlert: {
    color: "#F97316",
  },
  categoryMiniBar: {
    width: 40,
    height: 5,
    backgroundColor: "#DCFCE7",
    borderRadius: 3,
    overflow: "hidden",
  },
  categoryMiniBarAlert: {
    backgroundColor: "#FFEDD5",
  },
  categoryMiniFill: {
    height: "100%",
    borderRadius: 3,
  },
  categoryMiniQty: {
    fontSize: 9,
    fontWeight: "700",
    color: "#22C55E",
  },
  categoryMiniQtyAlert: {
    color: "#F97316",
  },
  // Action buttons
  actionBtnGreen: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#10B981",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  actionBtnBlue: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#3B82F6",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  actionBtnDisabled: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  actionBtnText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#fff",
  },
  actionBtnTextDisabled: {
    fontSize: 10,
    fontWeight: "600",
    color: "#94A3B8",
  },
  pendingBreakdown: {
    flexDirection: "row",
    gap: 6,
  },
  breakdownItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  breakdownDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  breakdownText: {
    fontSize: 9,
    fontWeight: "700",
    color: "#64748B",
  },
  metaInfo: {
    flexDirection: "row",
    gap: 4,
  },
  metaChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
  },
  metaChipText: {
    fontSize: 9,
    fontWeight: "700",
    color: "#64748B",
  },
  itemsList: {
    paddingVertical: 12,
    paddingHorizontal: 12,
    gap: 10,
  },
  fabContainer: {
    position: "absolute",
    bottom: 20,
    right: 20,
    flexDirection: "row",
    gap: 10,
    alignItems: "center",
  },
  stockBtn: {
    width: 44,
    height: 44,
    backgroundColor: "#8B5CF6",
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
    elevation: 6,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
  },
  menuBtn: {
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
