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
  TouchableOpacity,
  View,
} from "react-native";
import { supabase } from "../lib/supabase";

// --- Types ---
type Order = {
  pi_number: string;
  created_at: string;
  "party_name_&_address": string | null;
  pi_date: string | null;
  status: "Hold" | "Production" | "Ready" | "Dispatched";
};

type OrderItem = {
  board_category: any;
  paper1_code: any;
  paper2_code: any;
  finish: any;
  grade: any;
  id: number;
  pi_number: string;
  quantity: number;
  size?: string;
  thickness?: string;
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

  // Modal State
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [orderItems, setOrderItems] = useState<OrderItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);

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
    try {
      const { data, error } = await supabase
        .from("pi_items")
        .select("*")
        .eq("pi_number", order.pi_number);

      if (error) throw error;
      setOrderItems(data as OrderItem[]);
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingItems(false);
    }
  };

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

  const renderColumn = (status: string) => {
    const columnOrders = orders.filter((o) => o.status === status);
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
                <View style={styles.modalHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.modalTitle}>
                      PI: {selectedOrder.pi_number}
                    </Text>
                    <Text style={styles.modalSubtitle} numberOfLines={1}>
                      {selectedOrder["party_name_&_address"]}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setModalVisible(false)}
                    style={{ marginLeft: 10 }}
                  >
                    <MaterialIcons name="close" size={28} color="#555" />
                  </TouchableOpacity>
                </View>

                {/* Items List - Flexible Container */}
                <View style={styles.itemsContainer}>
                  <Text style={styles.sectionHeader}>Items Ordered</Text>
                  {loadingItems ? (
                    <ActivityIndicator
                      color="#1B98E0"
                      style={{ marginTop: 20 }}
                    />
                  ) : orderItems.length === 0 ? (
                    <Text style={{ color: "#999", fontStyle: "italic" }}>
                      No items found for this PI.
                    </Text>
                  ) : (
                    <FlatList
                      data={orderItems}
                      keyExtractor={(item) => item.id.toString()}
                      renderItem={({ item }) => (
                        <View style={styles.itemRow}>
                          <Text style={styles.itemName}>
                            {item.paper1_code ? ` ${item.paper1_code} /` : ""}
                            {item.paper2_code ? ` ${item.paper2_code} \n` : ""}
                            {item.board_category || "Item"}
                            {item.thickness ? ` ${item.thickness}` : ""}
                            {item.size ? ` ${item.size}` : ""}
                            {item.finish ? ` ${item.finish}` : ""}
                            {item.grade ? ` ${item.grade} GRADE` : ""}
                          </Text>
                          <Text style={styles.itemQty}>{item.quantity}</Text>
                        </View>
                      )}
                      // Remove maxHeight, use flex in container
                      contentContainerStyle={{ paddingBottom: 10 }}
                    />
                  )}
                </View>

                {/* Status Actions - Fixed Container */}
                <View style={styles.actionsContainer}>
                  <Text style={styles.sectionHeader}>Move Status</Text>
                  <View style={styles.statusGrid}>
                    {STATUS_COLS.map((status) => (
                      <TouchableOpacity
                        key={status}
                        style={[
                          styles.statusBtn,
                          selectedOrder.status === status &&
                            styles.statusBtnActive,
                          { borderColor: STATUS_COLORS[status].border },
                        ]}
                        onPress={() => updateStatus(status)}
                        disabled={selectedOrder.status === status}
                      >
                        <Text
                          style={[
                            styles.statusBtnText,
                            selectedOrder.status === status && {
                              color: "white",
                            },
                            selectedOrder.status !== status && {
                              color: STATUS_COLORS[status].text,
                            },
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
  boardContainer: {
    paddingHorizontal: 10,
    paddingVertical: 20,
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
    padding: 20,
    height: "80%", // Fixed height to ensure flex works correctly
    display: "flex",
    flexDirection: "column",
  },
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
    marginBottom: 10, // Some bottom padding
    flexShrink: 0, // Prevent actions from shrinking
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
