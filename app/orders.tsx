import { MaterialIcons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  FlatList,
  Modal,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import {
  ItemWithLogs,
  OrderItemRow,
  ProductionEntry,
  ProductionItem,
  T,
} from "../components/OrderItemRow";
import { supabase } from "../lib/supabase";

// --- Types ---
type Order = {
  pi_number: string;
  created_at: string;
  "party_name_&_address": string | null;
  pi_date: string | null;
  status: "Hold" | "Production" | "Ready" | "Dispatched";
};

// --- Constants ---
const COLUMN_WIDTH = Dimensions.get("window").width * 0.8; // 80% of screen width
const STATUS_COLS = ["Hold", "Production", "Ready", "Dispatched"] as const;

const STATUS_COLORS = {
  Hold: { bg: "#fff3e0", border: "#ffb74d", text: "#e65100" },
  Production: { bg: "#e3f2fd", border: "#64b5f6", text: "#1565c0" },
  Ready: { bg: "#e8f5e9", border: "#81c784", text: "#2e7d32" },
  Dispatched: { bg: "#f5f5f5", border: "#bdbdbd", text: "#757575" },
};

export default function OrdersScreen() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]);

  const [search, setSearch] = useState("");

  // Modal State
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [orderItems, setOrderItems] = useState<ItemWithLogs[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [expandedItems, setExpandedItems] = useState<Set<number>>(new Set());

  useEffect(() => {
    fetchOrders();
  }, []);

  const fetchOrders = async () => {
    try {
      // Calculate date 2 days ago for filtering dispatched orders
      const twoDaysAgo = new Date();
      twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);
      const isoDate = twoDaysAgo.toISOString();

      const { data: activeData, error: activeError } = await supabase
        .from("pi_data")
        .select("*")
        .neq("status", "Dispatched");

      if (activeError) throw activeError;

      const { data: dispatchedData, error: dispatchedError } = await supabase
        .from("pi_data")
        .select("*")
        .eq("status", "Dispatched")
        .gt("dispatched_date", isoDate);

      if (dispatchedError) throw dispatchedError;

      const combined = [...(activeData || []), ...(dispatchedData || [])];

      // Sort by updated_at desc (most recent activity on top)
      // Note: Assuming dispatched_date or updated_at exists. Fallback to created_at if needed.
      combined.sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );

      setOrders(combined as Order[]);
    } catch (e) {
      console.error(e);
      Alert.alert("Error", "Failed to fetch orders.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    fetchOrders();
  };

  // --- Modal Logic ---
  const openOrderDetails = async (order: Order) => {
    setSelectedOrder(order);
    setModalVisible(true);
    setLoadingItems(true);
    setExpandedItems(new Set());
    try {
      const [itemsRes, logsRes, paperStockRes] = await Promise.all([
        supabase.from("pi_items").select("*").eq("pi_number", order.pi_number),
        supabase
          .from("det_production_data_duplicate")
          .select("*")
          .eq("pi_number", order.pi_number),
        supabase.from("det_paper_stock_duplicate").select("paper_code, paper_name, paper_url"),
      ]);

      const items = itemsRes.data || [];
      const logs = (logsRes.data || []) as ProductionEntry[];
      const paperStock = paperStockRes.data || [];

      const enriched: ItemWithLogs[] = items.map((item: any) => {
        const itemLogs = logs
          .filter(
            (l) =>
              l.board_category === item.board_category &&
              parseFloat(l.thickness.toString()) === parseFloat(item.thickness) &&
              l.size === item.size &&
              l.finish === item.finish &&
              (l.grade === item.grade || l.grade === "C") &&
              l.paper1_code === item.paper1_code &&
              l.paper2_code === item.paper2_code
          )
          .sort(
            (a, b) =>
              new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          );
        const produced = itemLogs
          .filter((l) => l.grade === item.grade)
          .reduce((s, l) => s + (l.total || 0), 0);
        const pending = Math.max(0, item.quantity - produced);
        const paper1 = paperStock.find((p: any) => p.paper_code === item.paper1_code);
        const paper2 = paperStock.find((p: any) => p.paper_code === item.paper2_code);
        const productionItem: ProductionItem = {
          id: item.id,
          pi_number: item.pi_number,
          party_name: order["party_name_&_address"] || "Unknown",
          board_category: item.board_category,
          thickness: item.thickness,
          size: item.size,
          finish: item.finish,
          grade: item.grade,
          paper1_code: item.paper1_code,
          paper1_name: paper1?.paper_name || item.paper1_code,
          paper1_url: paper1?.paper_url || "",
          paper2_code: item.paper2_code,
          paper2_name: paper2?.paper_name || item.paper2_code,
          paper2_url: paper2?.paper_url || "",
          quantity: item.quantity,
          produced,
          pending,
          paper1_allocated_stock: 0,
          paper1_free_stock: 0,
          paper2_allocated_stock: 0,
          paper2_free_stock: 0,
          board_free_stock: 0,
          board_allocated_stock: 0,
          remarks: item.remark || undefined,
          remark_audio_url: item.remark_audio_url || null,
          is_revised: item.is_revised || false,
        };
        return { ...productionItem, itemLogs };
      });

      setOrderItems(enriched);
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingItems(false);
    }
  };

  const toggleExpandItem = (id: number) => {
    setExpandedItems((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const orderTotals = {
    quantity: orderItems.reduce((s, i) => s + i.quantity, 0),
    produced: orderItems.reduce((s, i) => s + i.produced, 0),
  };

  // Group by category + grade + thickness
  const groupedTotals = (() => {
    const map = new Map<string, { label: string; produced: number; total: number }>();
    orderItems.forEach((item) => {
      const key = `${item.board_category}|${item.grade}|${item.thickness}`;
      const label = `${item.board_category} ${item.grade} ${item.thickness}mm`;
      const existing = map.get(key);
      if (existing) {
        existing.produced += item.produced;
        existing.total += item.quantity;
      } else {
        map.set(key, { label, produced: item.produced, total: item.quantity });
      }
    });
    return Array.from(map.values());
  })();

  const updateStatus = async (newStatus: string) => {
    if (!selectedOrder) return;

    try {
      const updates: any = { status: newStatus };
      if (newStatus === "Dispatched") {
        updates.dispatched_date = new Date().toISOString();
      }

      const { error } = await supabase
        .from("pi_data")
        .update(updates)
        .eq("pi_number", selectedOrder.pi_number);

      if (error) throw error;

      // Update local state immediately
      setOrders((prev) =>
        prev.map((o) =>
          o.pi_number === selectedOrder.pi_number
            ? { ...o, status: newStatus as any }
            : o
        )
      );

      setModalVisible(false);
      setSelectedOrder(null);
      Alert.alert("Updated", `Order moved to ${newStatus}`);
    } catch (e) {
      Alert.alert("Error", "Failed to update status.");
    }
  };

  // --- Render Components ---

  const renderCard = (item: Order) => {
    const color = STATUS_COLORS[item.status];
    return (
      <TouchableOpacity
        style={[styles.card, { borderLeftColor: color.border }]}
        onPress={() => openOrderDetails(item)}
      >
        <View style={styles.cardHeader}>
          <Text style={styles.cardPi}>{item.pi_number}</Text>
          <Text style={styles.cardDate}>
            {item.pi_date
              ? new Date(item.pi_date).toLocaleDateString("en-GB", {
                  day: "2-digit",
                  month: "short",
                })
              : "N/A"}
          </Text>
        </View>
        <Text style={styles.cardParty} numberOfLines={2}>
          {item["party_name_&_address"] || "Unknown Party"}
        </Text>
      </TouchableOpacity>
    );
  };

  const filteredOrders = orders.filter((o) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      o.pi_number.toLowerCase().includes(q) ||
      (o["party_name_&_address"] || "").toLowerCase().includes(q)
    );
  });

  const renderColumn = (status: string) => {
    const columnOrders = filteredOrders.filter((o) => o.status === status);
    const color = STATUS_COLORS[status as keyof typeof STATUS_COLORS];

    return (
      <View style={styles.column} key={status}>
        <View
          style={[
            styles.columnHeader,
            { backgroundColor: color.bg, borderColor: color.border },
          ]}
        >
          <Text style={[styles.columnTitle, { color: color.text }]}>
            {status}
          </Text>
          <View style={[styles.countBadge, { backgroundColor: color.text }]}>
            <Text style={styles.countText}>{columnOrders.length}</Text>
          </View>
        </View>

        <FlatList
          data={columnOrders}
          renderItem={({ item }) => renderCard(item)}
          keyExtractor={(item) => item.pi_number}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
        />
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.searchBar}>
        <MaterialIcons name="search" size={20} color="#94A3B8" />
        <TextInput
          style={styles.searchInput}
          placeholder="Search by PI number or party name..."
          value={search}
          onChangeText={setSearch}
          placeholderTextColor="#94A3B8"
        />
        {search.length > 0 && (
          <TouchableOpacity onPress={() => setSearch("")}>
            <MaterialIcons name="close" size={20} color="#94A3B8" />
          </TouchableOpacity>
        )}
      </View>
      <ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        snapToInterval={COLUMN_WIDTH + 20} // Width + margin
        decelerationRate="fast"
        contentContainerStyle={styles.boardContainer}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        {loading ? (
          <View
            style={{
              width: Dimensions.get("window").width,
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <ActivityIndicator size="large" color="#1B98E0" />
          </View>
        ) : (
          STATUS_COLS.map((status) => renderColumn(status))
        )}
      </ScrollView>

      {/* --- Details Modal --- */}
      <Modal visible={modalVisible} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            {selectedOrder && (
              <>
                {/* Header — dashboard style */}
                <View style={styles.detailTopBar}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.detailPI}>{selectedOrder.pi_number}</Text>
                    <Text style={styles.detailParty} numberOfLines={1}>
                      {selectedOrder["party_name_&_address"] || "Unknown Party"}
                    </Text>
                  </View>
                  <View style={styles.detailBadges}>
                    <Text style={styles.detailBadgeDone}>{orderTotals.produced}</Text>
                    <Text style={styles.detailBadgeSep}>/</Text>
                    <Text style={styles.detailBadgeTotal}>{orderTotals.quantity}</Text>
                  </View>
                  <TouchableOpacity onPress={() => setModalVisible(false)} style={{ marginLeft: 8 }}>
                    <MaterialIcons name="close" size={26} color="#fff" />
                  </TouchableOpacity>
                </View>

                {/* Category/Grade/Thickness totals */}
                {groupedTotals.length > 0 && (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={styles.totalsStrip}
                    contentContainerStyle={styles.totalsStripContent}
                  >
                    {groupedTotals.map((g) => {
                      const done = g.produced >= g.total;
                      return (
                        <View key={g.label} style={[styles.totalPill, done && styles.totalPillDone]}>
                          <Text style={styles.totalPillLabel} numberOfLines={1}>
                            {g.label}
                          </Text>
                          <Text style={styles.totalPillValue}>
                            {g.produced}/{g.total}
                          </Text>
                        </View>
                      );
                    })}
                  </ScrollView>
                )}

                {/* Items — dashboard format */}
                {loadingItems ? (
                  <ActivityIndicator color="#1B98E0" style={{ marginTop: 40 }} />
                ) : orderItems.length === 0 ? (
                  <View style={styles.emptyState}>
                    <MaterialIcons name="inbox" size={48} color="#CBD5E1" />
                    <Text style={styles.emptyText}>No items found for this PI</Text>
                  </View>
                ) : (
                  <>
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
                    <FlatList
                      data={orderItems}
                      keyExtractor={(item) => item.id.toString()}
                      renderItem={({ item, index }) => (
                        <OrderItemRow
                          item={item}
                          index={index + 1}
                          isExpanded={expandedItems.has(item.id)}
                          onToggleExpand={() => toggleExpandItem(item.id)}
                          readOnly
                        />
                      )}
                      contentContainerStyle={{ paddingBottom: 10 }}
                      style={{ flex: 1 }}
                      showsVerticalScrollIndicator={false}
                    />
                  </>
                )}

                {/* Move Status */}
                <View style={styles.actionsContainer}>
                  <Text style={styles.sectionHeader}>Move Status</Text>
                  <View style={styles.statusGrid}>
                    {STATUS_COLS.map((status) => (
                      <TouchableOpacity
                        key={status}
                        style={[
                          styles.statusBtn,
                          selectedOrder.status === status && styles.statusBtnActive,
                          { borderColor: STATUS_COLORS[status].border },
                        ]}
                        onPress={() => updateStatus(status)}
                        disabled={selectedOrder.status === status}
                      >
                        <Text
                          style={[
                            styles.statusBtnText,
                            selectedOrder.status === status && { color: "white" },
                            selectedOrder.status !== status && { color: STATUS_COLORS[status].text },
                          ]}
                        >
                          {status}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f0f2f5" },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#fff",
    marginHorizontal: 10,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    gap: 8,
    elevation: 2,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontWeight: "500",
    color: "#1E293B",
    padding: 0,
  },
  boardContainer: {
    paddingHorizontal: 10,
    paddingVertical: 12,
    alignItems: "flex-start",
  },

  // Column Styles
  column: {
    width: COLUMN_WIDTH,
    backgroundColor: "#eef2f5",
    marginRight: 20,
    borderRadius: 12,
    maxHeight: "90%",
    paddingBottom: 10,
    elevation: 3,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
  },
  columnHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 12,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    borderBottomWidth: 2,
    marginBottom: 8,
  },
  columnTitle: { fontSize: 18, fontWeight: "bold" },
  countBadge: { borderRadius: 12, paddingHorizontal: 8, paddingVertical: 2 },
  countText: { color: "white", fontWeight: "bold", fontSize: 12 },
  listContent: { paddingHorizontal: 10 },

  // Card Styles
  card: {
    backgroundColor: "#fff",
    borderRadius: 8,
    padding: 12,
    marginBottom: 10,
    borderLeftWidth: 4,
    elevation: 2,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 1.5,
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  cardPi: { fontSize: 16, fontWeight: "bold", color: "#333" },
  cardDate: { fontSize: 12, color: "#888" },
  cardParty: { fontSize: 14, color: "#555" },

  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  modalContent: {
    backgroundColor: "#fff",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    overflow: "hidden",
    height: "90%",
    display: "flex",
    flexDirection: "column",
  },
  detailTopBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#0F172A",
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  detailPI: { fontSize: 15, fontWeight: "900", color: "#fff" },
  detailParty: { fontSize: 11, fontWeight: "600", color: "#94A3B8", marginTop: 2 },
  detailBadges: { flexDirection: "row", alignItems: "baseline", gap: 2 },
  detailBadgeDone: { fontSize: 16, fontWeight: "900", color: "#10B981" },
  detailBadgeSep: { fontSize: 14, fontWeight: "800", color: "#64748B" },
  detailBadgeTotal: { fontSize: 14, fontWeight: "800", color: "#94A3B8" },
  emptyState: { flex: 1, alignItems: "center", justifyContent: "center", padding: 40 },
  emptyText: { fontSize: 14, fontWeight: "600", color: "#94A3B8", marginTop: 12 },
  totalsStrip: {
    maxHeight: 42,
    backgroundColor: "#F8FAFC",
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  totalsStripContent: {
    flexDirection: "row",
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 6,
    alignItems: "center",
  },
  totalPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  totalPillDone: { backgroundColor: "#ECFDF5", borderColor: "#10B981" },
  totalPillLabel: { fontSize: 10, fontWeight: "700", color: "#475569" },
  totalPillValue: { fontSize: 11, fontWeight: "900", color: "#0F172A" },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 15,
    flexShrink: 0, // Prevent header from shrinking
  },
  modalTitle: { fontSize: 22, fontWeight: "bold", color: "#13293D" },
  modalSubtitle: { fontSize: 16, color: "#666", marginTop: 4 },

  sectionHeader: {
    fontSize: 16,
    fontWeight: "600",
    color: "#333",
    marginBottom: 10,
    marginTop: 5,
  },

  // Items Container (Flexible)
  itemsContainer: {
    flex: 1, // Takes up all remaining space
    backgroundColor: "#f9f9f9",
    paddingHorizontal: 15,
    paddingTop: 10,
    borderRadius: 10,
    marginBottom: 15,
    overflow: "hidden", // Ensures content doesn't bleed out
  },
  itemRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#eee",
  },
  itemName: { fontSize: 14, color: "#444", flex: 1, lineHeight: 20 },
  itemQty: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#1B98E0",
    marginLeft: 10,
  },

  // Actions Container (Fixed at bottom)
  actionsContainer: {
    padding: 14,
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    flexShrink: 0,
  },
  statusGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
  },
  statusBtn: {
    width: "48%",
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    marginBottom: 10,
  },
  statusBtnActive: { backgroundColor: "#13293D", borderColor: "#13293D" },
  statusBtnText: { fontWeight: "600", fontSize: 14 },
});
