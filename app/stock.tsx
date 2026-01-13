import { MaterialIcons } from "@expo/vector-icons";
import { Stack } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { supabase } from "../lib/supabase";

// --- Types ---
type PaperStockItem = {
  paper_code: string;
  paper_name: string | null;
  paper_url: string;
  paper_stock: number; // Main floor stock
  ac_room_stock: number; // AC room stock
  category: string;
};

type LaminatedStockItem = {
  id: string; // Composite key for grouping
  board_category: string;
  thickness: string;
  size: string;
  grade: string;
  finish: string;
  paper1_code: string | null;
  paper2_code: string | null;
  free_quantity: number;
  allocated_quantity: number;
};

type StockTab = "paper" | "board";

export default function StockScreen() {
  const [activeTab, setActiveTab] = useState<StockTab>("paper");
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  // Data States
  const [paperData, setPaperData] = useState<PaperStockItem[]>([]);
  const [boardData, setBoardData] = useState<LaminatedStockItem[]>([]);
  const [filteredPapers, setFilteredPapers] = useState<PaperStockItem[]>([]);
  const [filteredBoards, setFilteredBoards] = useState<LaminatedStockItem[]>(
    []
  );

  // Modal State
  const [modalVisible, setModalVisible] = useState(false);
  const [selectedPaper, setSelectedPaper] = useState<PaperStockItem | null>(
    null
  );
  const [selectedBoard, setSelectedBoard] = useState<LaminatedStockItem | null>(
    null
  );

  // Edit Inputs
  const [editVal1, setEditVal1] = useState(""); // Main stock (paper) or Free Quantity (board)
  const [editVal2, setEditVal2] = useState(""); // AC stock (paper only)
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    fetchStock();
  }, [activeTab]);

  // Filter Logic
  useEffect(() => {
    const query = search.toLowerCase().trim();

    if (activeTab === "paper") {
      if (!query) {
        setFilteredPapers(paperData);
      } else {
        const filtered = paperData.filter(
          (item) =>
            item.paper_code.toLowerCase().includes(query) ||
            (item.paper_name && item.paper_name.toLowerCase().includes(query))
        );
        setFilteredPapers(filtered);
      }
    } else {
      if (!query) {
        setFilteredBoards(boardData);
      } else {
        const filtered = boardData.filter(
          (item) =>
            item.board_category.toLowerCase().includes(query) ||
            item.finish?.toLowerCase().includes(query) ||
            item.thickness.toLowerCase().includes(query) ||
            (item.paper1_code &&
              item.paper1_code.toLowerCase().includes(query)) ||
            (item.paper2_code && item.paper2_code.toLowerCase().includes(query))
        );
        setFilteredBoards(filtered);
      }
    }
  }, [search, paperData, boardData, activeTab]);

  const fetchStock = async () => {
    setLoading(true);
    try {
      if (activeTab === "paper") {
        const { data, error } = await supabase
          .from("det_paper_stock_duplicate")
          .select("*")
          .order("paper_code");
        if (error) throw error;
        setPaperData(data as PaperStockItem[]);
      } else {
        // Fetch from the duplicate table with split statuses
        const { data, error } = await supabase
          .from("det_laminated_board_stock_duplicate")
          .select("*");

        if (error) throw error;

        // Group data by specs to show Free & Allocated together
        const grouped = data.reduce(
          (acc: Record<string, LaminatedStockItem>, curr: any) => {
            const key = `${curr.board_category}-${curr.thickness}-${curr.size}-${curr.grade}-${curr.finish}-${curr.paper1_code}-${curr.paper2_code}`;

            if (!acc[key]) {
              acc[key] = {
                id: key,
                board_category: curr.board_category,
                thickness: curr.thickness.toString(),
                size: curr.size,
                grade: curr.grade,
                finish: curr.finish,
                paper1_code: curr.paper1_code,
                paper2_code: curr.paper2_code,
                free_quantity: curr.status === "FREE" ? curr.quantity : 0,
                allocated_quantity:
                  curr.status === "ALLOCATED" ? curr.quantity : 0,
              };
            } else {
              if (curr.status === "FREE")
                acc[key].free_quantity += curr.quantity;
              if (curr.status === "ALLOCATED")
                acc[key].allocated_quantity += curr.quantity;
            }
            return acc;
          },
          {}
        );

        setBoardData(Object.values(grouped));
      }
    } catch (e) {
      console.error(e);
      Alert.alert("Error", "Failed to fetch stock data.");
    } finally {
      setLoading(false);
    }
  };

  const openPaperEdit = (item: PaperStockItem) => {
    setSelectedPaper(item);
    setSelectedBoard(null);
    setEditVal1(item.paper_stock?.toString() || "0");
    setEditVal2(item.ac_room_stock?.toString() || "0");
    setModalVisible(true);
  };

  const openBoardEdit = (item: LaminatedStockItem) => {
    setSelectedBoard(item);
    setSelectedPaper(null);
    setEditVal1(item.free_quantity?.toString() || "0");
    setModalVisible(true);
  };

  const handleUpdate = async () => {
    setUpdating(true);
    try {
      if (activeTab === "paper" && selectedPaper) {
        const newMain = parseInt(editVal1, 10);
        const newAc = parseInt(editVal2, 10);
        if (isNaN(newMain) || isNaN(newAc)) throw new Error("Invalid Number");

        const { error } = await supabase
          .from("det_paper_stock_duplicate")
          .update({ paper_stock: newMain, ac_room_stock: newAc })
          .eq("paper_code", selectedPaper.paper_code);

        if (error) throw error;
        fetchStock();
      } else if (activeTab === "board" && selectedBoard) {
        const newFreeQty = parseInt(editVal1, 10);
        if (isNaN(newFreeQty)) throw new Error("Invalid Number");

        // Target the 'FREE' status record specifically for manual edits
        const { error } = await supabase
          .from("det_laminated_board_stock_duplicate")
          .update({
            quantity: newFreeQty,
            last_updated: new Date().toISOString(),
          })
          .match({
            board_category: selectedBoard.board_category,
            thickness: parseFloat(selectedBoard.thickness),
            size: selectedBoard.size,
            grade: selectedBoard.grade,
            finish: selectedBoard.finish,
            paper1_code: selectedBoard.paper1_code,
            paper2_code: selectedBoard.paper2_code,
            status: "FREE",
          });

        if (error) throw error;
        fetchStock();
      }

      setModalVisible(false);
      Alert.alert("Success", "Stock updated successfully.");
    } catch (e: any) {
      Alert.alert("Error", e.message || "Failed to update.");
    } finally {
      setUpdating(false);
    }
  };

  const renderPaperItem = ({ item }: { item: PaperStockItem }) => (
    <TouchableOpacity style={styles.card} onPress={() => openPaperEdit(item)}>
      <Image
        source={{ uri: item.paper_url }}
        style={styles.thumbnail}
        defaultSource={{
          uri: "https://placehold.co/100x100/eee/ccc?text=Paper",
        }}
      />
      <View style={styles.infoContainer}>
        <Text style={styles.itemTitle}>{item.paper_code}</Text>
        <Text style={styles.itemSubtitle} numberOfLines={1}>
          {item.paper_name || "No Name"}
        </Text>
        <View style={styles.badgeContainer}>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{item.category || "Standard"}</Text>
          </View>
        </View>
      </View>
      <View style={styles.stockContainer}>
        <View style={styles.stockRow}>
          <Text style={styles.stockLabel}>Main:</Text>
          <Text
            style={[
              styles.stockValue,
              item.paper_stock < 50 && styles.lowStock,
            ]}
          >
            {item.paper_stock}
          </Text>
        </View>
        <View style={styles.stockRow}>
          <Text style={styles.stockLabel}>AC:</Text>
          <Text
            style={[
              styles.stockValue,
              item.ac_room_stock < 20 && styles.lowStock,
            ]}
          >
            {item.ac_room_stock}
          </Text>
        </View>
      </View>
    </TouchableOpacity>
  );

  const renderBoardItem = ({ item }: { item: LaminatedStockItem }) => {
    const total = item.free_quantity + item.allocated_quantity;

    return (
      <TouchableOpacity
        style={styles.boardCard}
        onPress={() => openBoardEdit(item)}
      >
        <View style={styles.boardHeader}>
          <View style={{ flex: 1 }}>
            <Text style={styles.boardTitle}>
              {item.paper1_code || "None"} / {item.paper2_code || "None"}
            </Text>
            <Text style={styles.boardSpecs}>
              {item.size} • {item.finish} • {item.grade} GRADE
            </Text>
          </View>
          <View style={styles.totalBadge}>
            <Text style={styles.totalLabel}>TOTAL</Text>
            <Text style={styles.totalText}>{total}</Text>
          </View>
        </View>

        <View style={styles.stockSplitRow}>
          <View style={styles.splitItem}>
            <View style={[styles.statusDot, { backgroundColor: "#10B981" }]} />
            <Text style={styles.splitLabel}>FREE:</Text>
            <Text style={styles.splitValue}>{item.free_quantity}</Text>
          </View>
          <View style={styles.splitItem}>
            <View style={[styles.statusDot, { backgroundColor: "#6366F1" }]} />
            <Text style={styles.splitLabel}>ALLOCATED:</Text>
            <Text style={styles.splitValue}>{item.allocated_quantity}</Text>
          </View>
        </View>

        <View style={styles.boardFooter}>
          <MaterialIcons name="dashboard" size={14} color="#94A3B8" />
          <Text style={styles.footerText}>
            {item.board_category} {item.thickness}mm
          </Text>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <Stack.Screen options={{ title: "Inventory Management" }} />

      <View style={styles.header}>
        <View style={styles.tabsContainer}>
          <TouchableOpacity
            style={[styles.tab, activeTab === "paper" && styles.activeTab]}
            onPress={() => setActiveTab("paper")}
          >
            <Text
              style={[
                styles.tabText,
                activeTab === "paper" && styles.activeTabText,
              ]}
            >
              Papers
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tab, activeTab === "board" && styles.activeTab]}
            onPress={() => setActiveTab("board")}
          >
            <Text
              style={[
                styles.tabText,
                activeTab === "board" && styles.activeTabText,
              ]}
            >
              Laminated Boards
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.searchContainer}>
          <MaterialIcons
            name="search"
            size={22}
            color="#64748B"
            style={styles.searchIcon}
          />
          <TextInput
            style={styles.searchInput}
            placeholder={
              activeTab === "paper"
                ? "Search Paper Code..."
                : "Search spec or papers..."
            }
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
      </View>

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#0F172A" />
        </View>
      ) : (
        <View style={styles.content}>
          {activeTab === "paper" ? (
            <FlatList
              data={filteredPapers}
              renderItem={renderPaperItem}
              keyExtractor={(item) => item.paper_code}
              contentContainerStyle={styles.list}
              ListEmptyComponent={
                <View style={styles.centered}>
                  <Text style={styles.emptyText}>No papers found.</Text>
                </View>
              }
            />
          ) : (
            <FlatList
              data={filteredBoards}
              renderItem={renderBoardItem}
              keyExtractor={(item) => item.id}
              contentContainerStyle={styles.list}
              ListEmptyComponent={
                <View style={styles.centered}>
                  <Text style={styles.emptyText}>No boards in inventory.</Text>
                </View>
              }
            />
          )}
        </View>
      )}

      <Modal visible={modalVisible} transparent animationType="fade">
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalOverlay}
        >
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Update Inventory</Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <MaterialIcons name="close" size={24} color="#64748B" />
              </TouchableOpacity>
            </View>

            <View>
              {activeTab === "paper" && selectedPaper ? (
                <>
                  <Text style={styles.modalSubtitle}>
                    {selectedPaper.paper_code}
                  </Text>
                  <Text style={styles.modalDesc}>
                    {selectedPaper.paper_name}
                  </Text>
                  <View style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>Main Floor Stock</Text>
                    <TextInput
                      style={styles.input}
                      value={editVal1}
                      onChangeText={setEditVal1}
                      keyboardType="numeric"
                    />
                  </View>
                  <View style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>AC Room Stock</Text>
                    <TextInput
                      style={styles.input}
                      value={editVal2}
                      onChangeText={setEditVal2}
                      keyboardType="numeric"
                    />
                  </View>
                </>
              ) : selectedBoard ? (
                <>
                  <Text style={styles.modalSubtitle}>
                    {selectedBoard.paper1_code} / {selectedBoard.paper2_code}
                  </Text>
                  <Text style={styles.modalDesc}>
                    {selectedBoard.board_category} {selectedBoard.thickness}mm •{" "}
                    {selectedBoard.grade} Grade
                  </Text>
                  <View style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>Free Stock Quantity</Text>
                    <Text style={styles.inputHint}>
                      Manual adjustments target the 'Free' stock pool.
                    </Text>
                    <TextInput
                      style={styles.input}
                      value={editVal1}
                      onChangeText={setEditVal1}
                      keyboardType="numeric"
                    />
                  </View>
                </>
              ) : null}

              <TouchableOpacity
                style={[styles.saveButton, updating && { opacity: 0.5 }]}
                onPress={handleUpdate}
                disabled={updating}
              >
                {updating ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.saveButtonText}>Confirm Update</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F8FAFC" },
  centered: { flex: 1, justifyContent: "center", alignItems: "center" },
  header: {
    backgroundColor: "#fff",
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  tabsContainer: {
    flexDirection: "row",
    backgroundColor: "#F1F5F9",
    borderRadius: 12,
    padding: 4,
    marginBottom: 16,
  },
  tab: { flex: 1, paddingVertical: 10, alignItems: "center", borderRadius: 8 },
  activeTab: {
    backgroundColor: "#fff",
    elevation: 2,
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 5,
  },
  tabText: { fontSize: 13, fontWeight: "600", color: "#64748B" },
  activeTabText: { color: "#0F172A", fontWeight: "700" },
  searchContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F1F5F9",
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
  },
  searchIcon: { marginRight: 8 },
  searchInput: { flex: 1, fontSize: 15, color: "#1E293B", fontWeight: "500" },
  content: { flex: 1 },
  list: { padding: 12 },
  emptyText: { fontSize: 14, color: "#94A3B8", fontWeight: "500" },

  // Paper Card
  card: {
    backgroundColor: "#fff",
    flexDirection: "row",
    padding: 12,
    marginBottom: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  thumbnail: {
    width: 50,
    height: 50,
    borderRadius: 8,
    backgroundColor: "#F1F5F9",
  },
  infoContainer: { flex: 1, marginLeft: 12, justifyContent: "center" },
  itemTitle: { fontSize: 15, fontWeight: "700", color: "#0F172A" },
  itemSubtitle: { fontSize: 12, color: "#64748B", marginTop: 2 },
  badgeContainer: { flexDirection: "row", marginTop: 4 },
  badge: {
    backgroundColor: "#EFF6FF",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  badgeText: { fontSize: 9, color: "#2563EB", fontWeight: "700" },
  stockContainer: {
    alignItems: "flex-end",
    justifyContent: "center",
    minWidth: 70,
  },
  stockRow: { flexDirection: "row", alignItems: "center", marginBottom: 2 },
  stockLabel: {
    fontSize: 11,
    color: "#94A3B8",
    marginRight: 4,
    fontWeight: "600",
  },
  stockValue: { fontSize: 14, fontWeight: "700", color: "#1E293B" },
  lowStock: { color: "#EF4444" },

  // Board Card
  boardCard: {
    backgroundColor: "#fff",
    padding: 16,
    marginBottom: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    elevation: 1,
  },
  boardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 12,
  },
  boardTitle: { fontSize: 16, fontWeight: "800", color: "#0F172A" },
  boardSpecs: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 4,
    fontWeight: "500",
  },
  totalBadge: {
    backgroundColor: "#0F172A",
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignItems: "center",
    minWidth: 65,
  },
  totalLabel: {
    fontSize: 7,
    color: "rgba(255,255,255,0.6)",
    fontWeight: "900",
    marginBottom: 2,
  },
  totalText: { fontSize: 16, color: "#fff", fontWeight: "900" },

  stockSplitRow: {
    flexDirection: "row",
    backgroundColor: "#F8FAFC",
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
    gap: 16,
  },
  splitItem: { flexDirection: "row", alignItems: "center" },
  statusDot: { width: 6, height: 6, borderRadius: 3, marginRight: 6 },
  splitLabel: {
    fontSize: 10,
    fontWeight: "800",
    color: "#64748B",
    marginRight: 4,
  },
  splitValue: { fontSize: 13, fontWeight: "700", color: "#0F172A" },

  boardFooter: {
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    paddingTop: 10,
  },
  footerText: {
    fontSize: 12,
    color: "#94A3B8",
    marginLeft: 6,
    fontWeight: "600",
  },

  // Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.6)",
    justifyContent: "center",
    padding: 20,
  },
  modalContent: { backgroundColor: "#fff", borderRadius: 20, padding: 20 },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 20,
  },
  modalTitle: { fontSize: 18, fontWeight: "800", color: "#0F172A" },
  modalSubtitle: {
    fontSize: 18,
    fontWeight: "700",
    color: "#0F172A",
    marginBottom: 4,
  },
  modalDesc: {
    fontSize: 13,
    color: "#64748B",
    marginBottom: 20,
    fontWeight: "500",
  },
  inputGroup: { marginBottom: 16 },
  inputLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: "#475569",
    marginBottom: 6,
  },
  inputHint: {
    fontSize: 11,
    color: "#94A3B8",
    marginBottom: 8,
    fontStyle: "italic",
  },
  input: {
    backgroundColor: "#F1F5F9",
    borderRadius: 10,
    padding: 14,
    fontSize: 16,
    fontWeight: "600",
    color: "#0F172A",
  },
  saveButton: {
    backgroundColor: "#0F172A",
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: "center",
    marginTop: 8,
  },
  saveButtonText: { color: "#fff", fontSize: 15, fontWeight: "800" },
});
