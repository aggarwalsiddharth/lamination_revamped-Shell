import { MaterialIcons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  LayoutAnimation,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  UIManager,
  View,
} from "react-native";
import { supabase } from "../lib/supabase";

// --- Type Definitions ---
export type PaperStock = {
  paper_code: string;
  paper_name: string | null;
  paper_url: string;
};

export type OrderPI = {
  pi_number: string;
  "party_name_&_address": string | null;
  pi_date: string | null;
  status: string;
};

// Enable LayoutAnimation on Android
if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

// --- Helper Functions ---

/**
 * Unified Logic: Determines the "Business Production Date" and Shift.
 * The date does not flip to the next day until 8:00 AM.
 */
const getProductionDateAndShift = async () => {
  const now = new Date();
  const currentHour = now.getHours();

  // 1. Determine Automatic Shift
  let shift = currentHour >= 8 && currentHour < 20 ? "Day" : "Night";

  // 2. Check for Manual Shift Override from Dashboard
  const manualShift = await AsyncStorage.getItem("@global_shift");
  if (manualShift) {
    shift = manualShift;
  }

  // 3. Determine Production Date
  // Entries between 00:00 and 07:59 belong to the previous day's shift cycle
  let productionDate = new Date(now);
  if (currentHour < 8) {
    productionDate.setDate(now.getDate() - 1);
  }

  // 4. Format as YYYY-MM-DD
  const year = productionDate.getFullYear();
  const month = String(productionDate.getMonth() + 1).padStart(2, "0");
  const day = String(productionDate.getDate()).padStart(2, "0");
  const dateStr = `${year}-${month}-${day}`;

  return { shift, dateStr };
};

// Helper to update Laminated Board Stock
const updateLaminatedStock = async (
  details: {
    board_category: string;
    thickness: number;
    size: string;
    finish: string;
    paper1_code: string | null;
    paper2_code: string | null;
    grade: string;
  },
  change: number
) => {
  if (change === 0) return;

  try {
    let query = supabase
      .from("laminated_board_stock")
      .select("*")
      .eq("board_category", details.board_category)
      .eq("thickness", details.thickness)
      .eq("size", details.size)
      .eq("finish", details.finish)
      .eq("grade", details.grade);

    if (details.paper1_code)
      query = query.eq("paper1_code", details.paper1_code);
    else query = query.is("paper1_code", null);

    if (details.paper2_code)
      query = query.eq("paper2_code", details.paper2_code);
    else query = query.is("paper2_code", null);

    const { data, error } = await query;

    if (error) {
      console.error("Stock fetch error:", error);
      return;
    }

    if (data && data.length > 0) {
      const item = data[0];
      const newQty = (item.quantity || 0) + change;
      const finalQty = newQty < 0 ? 0 : newQty;

      await supabase
        .from("laminated_board_stock")
        .update({ quantity: finalQty, last_updated: new Date().toISOString() })
        .eq("id", item.id);
    } else if (change > 0) {
      await supabase.from("laminated_board_stock").insert([
        {
          ...details,
          quantity: change,
        },
      ]);
    }
  } catch (err) {
    console.error("Failed to update laminated stock:", err);
  }
};

// --- Reusable Components ---
type SegmentedControlProps = {
  label: string;
  options: readonly string[];
  selected: string;
  onSelect: (option: string) => void;
};
const SegmentedControl: React.FC<SegmentedControlProps> = ({
  label,
  options,
  selected,
  onSelect,
}) => (
  <View style={styles.segmentContainer}>
    <Text style={styles.label}>{label}</Text>
    <View style={styles.segmentGroup}>
      {options.map((option) => (
        <TouchableOpacity
          key={option}
          style={[
            styles.segmentButton,
            selected === option && styles.segmentButtonActive,
          ]}
          onPress={() => onSelect(option)}
        >
          <Text
            style={[
              styles.segmentButtonText,
              selected === option && styles.segmentButtonTextActive,
            ]}
          >
            {option}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  </View>
);

type DropdownButtonProps = {
  label: string;
  value: string | null;
  placeholder: string;
  onPress: () => void;
};
const DropdownButton: React.FC<DropdownButtonProps> = ({
  label,
  value,
  placeholder,
  onPress,
}) => (
  <View style={styles.dropdownButtonContainer}>
    <Text style={styles.label}>{label}</Text>
    <TouchableOpacity style={styles.dropdownButton} onPress={onPress}>
      <Text
        style={[
          styles.dropdownButtonText,
          !value && styles.dropdownPlaceholder,
        ]}
      >
        {value || placeholder}
      </Text>
      <MaterialIcons name="keyboard-arrow-down" size={24} color="#555" />
    </TouchableOpacity>
  </View>
);

type NumberInputProps = {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
};
const NumberInput: React.FC<NumberInputProps> = ({
  label,
  value,
  onChangeText,
}) => (
  <View style={styles.dropdownButtonContainer}>
    <Text style={styles.label}>{label}</Text>
    <TextInput
      style={styles.textInput}
      value={value}
      onChangeText={onChangeText}
      keyboardType="number-pad"
      placeholder="0"
    />
  </View>
);

// --- Main Form Component ---
export default function PressFormScreen() {
  const params = useLocalSearchParams<{
    pressNumber: string;
    entryId?: string;
  }>();
  const router = useRouter();

  const pressNumber = Array.isArray(params.pressNumber)
    ? params.pressNumber[0]
    : params.pressNumber;
  const entryId = Array.isArray(params.entryId)
    ? params.entryId[0]
    : params.entryId;
  const isEditMode = !!entryId;

  if (!pressNumber) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centered}>
          <Text style={styles.cardTitle}>Loading...</Text>
        </View>
      </SafeAreaView>
    );
  }

  const storageKey = `@boardType_press_${pressNumber}`;

  // --- Dynamic Options State ---
  const [categories, setCategories] = useState<string[]>([]);
  const [sizes, setSizes] = useState<string[]>([]);
  const [thicknesses, setThicknesses] = useState<number[]>([]);
  const [finishes, setFinishes] = useState<string[]>([]);
  const [isOptionsLoading, setIsOptionsLoading] = useState(true);

  // --- Form State ---
  const [isQuickSetCollapsed, setIsQuickSetCollapsed] = useState<boolean>(true);
  const [isLoaded, setIsLoaded] = useState<boolean>(false);
  const [loadingEntry, setLoadingEntry] = useState<boolean>(false);

  const [category, setCategory] = useState<string>("");
  const [size, setSize] = useState<string>("");
  const [thickness, setThickness] = useState<number>(0);
  const [finish, setFinish] = useState<string>("");

  const [paper1, setPaper1] = useState<string | null>(null);
  const [paper2, setPaper2] = useState<string | null>(null);
  const [order, setOrder] = useState<string | null>(null);
  const [partyName, setPartyName] = useState<string | null>(null);

  const [quantityA, setQuantityA] = useState<string>("");
  const [quantityA2, setQuantityA2] = useState<string>("");
  const [quantityC, setQuantityC] = useState<string>("");
  const [quantityBlister, setQuantityBlister] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [originalEntry, setOriginalEntry] = useState<any>(null);

  const [paperModalVisible, setPaperModalVisible] = useState<boolean>(false);
  const [paperModalTarget, setPaperModalTarget] = useState<
    "paper1" | "paper2" | null
  >(null);
  const [orderModalVisible, setOrderModalVisible] = useState<boolean>(false);

  // --- Fetch Dynamic Options ---
  useEffect(() => {
    const fetchOptions = async () => {
      try {
        const [catRes, sizeRes, thickRes, finishRes] = await Promise.all([
          supabase.from("board_categories_for_app_use").select("name"),
          supabase.from("sizes_for_app_use").select("name"),
          supabase.from("thicknesses_for_app_use").select("value"),
          supabase.from("finishes_for_app_use").select("name"),
        ]);

        const fetchedCats = catRes.data?.map((i) => i.name) || [];
        const fetchedSizes = sizeRes.data?.map((i) => i.name) || [];
        const fetchedThicks = thickRes.data?.map((i) => i.value) || [];
        const fetchedFinishes = finishRes.data?.map((i) => i.name) || [];

        setCategories(fetchedCats);
        setSizes(fetchedSizes);
        setThicknesses(fetchedThicks);
        setFinishes(fetchedFinishes);

        if (!isEditMode) {
          if (fetchedCats.length) setCategory(fetchedCats[0]);
          if (fetchedSizes.length) setSize(fetchedSizes[0]);
          if (fetchedThicks.length) setThickness(fetchedThicks[0]);
          if (fetchedFinishes.length) setFinish(fetchedFinishes[0]);
        }
      } catch (e) {
        console.error("Failed to fetch board options", e);
      } finally {
        setIsOptionsLoading(false);
      }
    };
    fetchOptions();
  }, [isEditMode]);

  // --- Load Cached Settings ---
  useEffect(() => {
    if (isEditMode || isOptionsLoading) return;
    const loadSettings = async () => {
      try {
        const jsonValue = await AsyncStorage.getItem(storageKey);
        if (jsonValue != null) {
          const data = JSON.parse(jsonValue);
          if (data.category) setCategory(data.category);
          if (data.size) setSize(data.size);
          if (data.thickness) setThickness(data.thickness);
          if (data.finish) setFinish(data.finish);
        }
      } catch (e) {
        console.error("Failed to load settings", e);
      } finally {
        setIsLoaded(true);
      }
    };
    loadSettings();
  }, [storageKey, isEditMode, isOptionsLoading]);

  // --- Load Entry for Editing ---
  useEffect(() => {
    if (!entryId || isOptionsLoading) return;
    const fetchEntry = async () => {
      setLoadingEntry(true);
      try {
        const { data, error } = await supabase
          .from("production_data")
          .select("*")
          .eq("id", entryId)
          .single();

        if (error) throw error;
        if (data) {
          setOriginalEntry(data);
          setCategory(data.board_category);
          setSize(data.size);
          setThickness(data.thickness);
          setFinish(data.finish);
          setPaper1(data.paper1_code);
          setPaper2(data.paper2_code);
          setOrder(data.pi_number);
          setPartyName(data.party_name);
          setQuantityA(data.A_grade?.toString() || "");
          setQuantityA2(data.A2_grade?.toString() || "");
          setQuantityC(data.C_grade?.toString() || "");
          setQuantityBlister(data.BLISTER_grade?.toString() || "");
          setIsQuickSetCollapsed(false);
        }
      } catch (e) {
        Alert.alert("Error", "Failed to load entry.");
        router.back();
      } finally {
        setLoadingEntry(false);
        setIsLoaded(true);
      }
    };
    fetchEntry();
  }, [entryId, isOptionsLoading]);

  // --- Auto-Save Settings ---
  useEffect(() => {
    if (!isLoaded || isOptionsLoading) return;
    const saveSettings = async () => {
      const data = { category, size, thickness, finish };
      try {
        await AsyncStorage.setItem(storageKey, JSON.stringify(data));
      } catch (e) {
        console.error(e);
      }
    };
    saveSettings();
  }, [
    category,
    size,
    thickness,
    finish,
    storageKey,
    isLoaded,
    isOptionsLoading,
  ]);

  // --- Actions ---
  const toggleQuickSet = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setIsQuickSetCollapsed(!isQuickSetCollapsed);
  };

  const handleSelectPaper1 = () => {
    setPaperModalTarget("paper1");
    setPaperModalVisible(true);
  };
  const handleSelectPaper2 = () => {
    setPaperModalTarget("paper2");
    setPaperModalVisible(true);
  };
  const handlePaperSelect = (paper: PaperStock) => {
    if (paperModalTarget === "paper1") setPaper1(paper.paper_code);
    else if (paperModalTarget === "paper2") setPaper2(paper.paper_code);
    setPaperModalVisible(false);
    setPaperModalTarget(null);
  };
  const handleSelectOrder = () => setOrderModalVisible(true);
  const handleOrderSelect = (selectedOrder: OrderPI) => {
    setOrder(selectedOrder.pi_number);
    setPartyName(selectedOrder["party_name_&_address"]);
    setOrderModalVisible(false);
  };

  const handleSubmit = async () => {
    if (!paper1 || !paper2 || !order || !quantityA) {
      Alert.alert("Missing Information", "Please fill out all fields.");
      return;
    }

    if (isSubmitting) return;
    setIsSubmitting(true);

    const qtyA = parseInt(quantityA, 10) || 0;
    const qtyA2 = parseInt(quantityA2, 10) || 0;
    const qtyC = parseInt(quantityC, 10) || 0;
    const qtyBlister = parseInt(quantityBlister, 10) || 0;
    const totalQty = qtyA + qtyA2 + qtyC + qtyBlister;

    // Use the UNIFIED logic to determine the date/shift for storage
    const { shift, dateStr } = await getProductionDateAndShift();

    try {
      if (isEditMode && originalEntry) {
        // REVERT STOCK
        const gradesToRevert = [
          { name: "A", qty: originalEntry.A_grade },
          { name: "A2", qty: originalEntry.A2_grade },
          { name: "C", qty: originalEntry.C_grade },
          { name: "BLISTER", qty: originalEntry.BLISTER_grade },
        ];
        for (const g of gradesToRevert) {
          if (g.qty > 0) {
            await updateLaminatedStock(
              {
                board_category: originalEntry.board_category,
                thickness: originalEntry.thickness,
                size: originalEntry.size,
                finish: originalEntry.finish,
                paper1_code: originalEntry.paper1_code,
                paper2_code: originalEntry.paper2_code,
                grade: g.name,
              },
              -g.qty
            );
          }
        }

        // UPDATE
        const { error } = await supabase
          .from("production_data")
          .update({
            pi_number: order,
            party_name: partyName,
            board_category: category,
            thickness: thickness,
            size: size,
            paper1_code: paper1,
            paper2_code: paper2,
            finish: finish,
            A_grade: qtyA,
            A2_grade: qtyA2,
            C_grade: qtyC,
            BLISTER_grade: qtyBlister,
            total: totalQty,
          })
          .eq("id", entryId);

        if (error) throw error;

        // APPLY NEW
        const newGrades = [
          { n: "A", q: qtyA },
          { n: "A2", q: qtyA2 },
          { n: "C", q: qtyC },
          { n: "BLISTER", q: qtyBlister },
        ];
        for (const g of newGrades) {
          if (g.q > 0)
            await updateLaminatedStock(
              {
                board_category: category,
                thickness,
                size,
                finish,
                paper1_code: paper1,
                paper2_code: paper2,
                grade: g.n,
              },
              g.q
            );
        }

        Alert.alert("Success", "Entry updated.", [
          { text: "OK", onPress: () => router.back() },
        ]);
      } else {
        // INSERT
        const { error } = await supabase.from("production_data").insert([
          {
            production_date: dateStr,
            shift: shift,
            press_number: parseInt(pressNumber, 10),
            pi_number: order,
            party_name: partyName,
            board_category: category,
            thickness: thickness,
            size: size,
            paper1_code: paper1,
            paper2_code: paper2,
            finish: finish,
            A_grade: qtyA,
            A2_grade: qtyA2,
            C_grade: qtyC,
            BLISTER_grade: qtyBlister,
            total: totalQty,
            created_at: new Date().toISOString(),
          },
        ]);

        if (error) throw error;

        const newGrades = [
          { n: "A", q: qtyA },
          { n: "A2", q: qtyA2 },
          { n: "C", q: qtyC },
          { n: "BLISTER", q: qtyBlister },
        ];
        for (const g of newGrades) {
          if (g.q > 0)
            await updateLaminatedStock(
              {
                board_category: category,
                thickness,
                size,
                finish,
                paper1_code: paper1,
                paper2_code: paper2,
                grade: g.n,
              },
              g.q
            );
        }

        Alert.alert("Success", "Production entry saved.", [
          { text: "OK", onPress: () => router.back() },
        ]);
      }
    } catch (err: any) {
      Alert.alert("Error", err.message || "Submission failed.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loadingEntry || isOptionsLoading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color="#1B98E0" />
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <Stack.Screen
        options={{ title: isEditMode ? `Edit Entry` : `New Entry` }}
      />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* --- Board Type Card --- */}
        <View style={styles.card}>
          <TouchableOpacity
            style={styles.quickSetHeader}
            onPress={toggleQuickSet}
            activeOpacity={0.7}
          >
            <View style={styles.quickSetHeaderTextContainer}>
              <Text style={styles.cardTitle}>Board Type</Text>
              {isQuickSetCollapsed && (
                <Text style={styles.quickSetSummaryText} numberOfLines={1}>
                  {`${category} | ${size} | ${thickness}mm | ${finish}`}
                </Text>
              )}
            </View>
            <MaterialIcons
              name={isQuickSetCollapsed ? "expand-more" : "expand-less"}
              size={30}
              color="#555"
            />
          </TouchableOpacity>

          {!isQuickSetCollapsed && (
            <View style={styles.quickSetContent}>
              <SegmentedControl
                label="Category"
                options={categories}
                selected={category}
                onSelect={setCategory}
              />
              <SegmentedControl
                label="Size"
                options={sizes}
                selected={size}
                onSelect={setSize}
              />
              <SegmentedControl
                label="Thickness (mm)"
                options={thicknesses.map((t) => t.toString())}
                selected={thickness.toString()}
                onSelect={(val) => setThickness(parseFloat(val))}
              />
              <SegmentedControl
                label="Finish"
                options={finishes}
                selected={finish}
                onSelect={setFinish}
              />
            </View>
          )}
        </View>

        {/* --- Production Details Card --- */}
        <View style={styles.card}>
          <View style={styles.cardContent}>
            <Text style={styles.cardTitle}>Production Details</Text>
            <View style={styles.horizontalRow}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <DropdownButton
                  label="Paper 1 (Top)"
                  value={paper1}
                  placeholder="Select Paper"
                  onPress={handleSelectPaper1}
                />
              </View>
              <View style={{ flex: 1, marginLeft: 8 }}>
                <DropdownButton
                  label="Paper 2 (Bottom)"
                  value={paper2}
                  placeholder="Select Paper"
                  onPress={handleSelectPaper2}
                />
              </View>
            </View>
            <DropdownButton
              label="Order (PI)"
              value={order}
              placeholder="Select Order"
              onPress={handleSelectOrder}
            />
            <View style={styles.horizontalRow}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <NumberInput
                  label="Quantity (Grade A)"
                  value={quantityA}
                  onChangeText={setQuantityA}
                />
              </View>
              <View style={{ flex: 1, marginLeft: 8 }}>
                <NumberInput
                  label="Quantity (Grade A2)"
                  value={quantityA2}
                  onChangeText={setQuantityA2}
                />
              </View>
            </View>
            <View style={styles.horizontalRow}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <NumberInput
                  label="Quantity (Grade B)"
                  value={quantityC}
                  onChangeText={setQuantityC}
                />
              </View>
              <View style={{ flex: 1, marginLeft: 8 }}>
                <NumberInput
                  label="Quantity (Blister)"
                  value={quantityBlister}
                  onChangeText={setQuantityBlister}
                />
              </View>
            </View>
          </View>
        </View>

        <TouchableOpacity
          style={[
            styles.submitButton,
            isSubmitting && styles.submitButtonDisabled,
          ]}
          onPress={handleSubmit}
          disabled={isSubmitting}
        >
          {isSubmitting ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.submitButtonText}>
              {isEditMode ? "Update Entry" : "Submit Entry"}
            </Text>
          )}
        </TouchableOpacity>
      </ScrollView>

      <PaperSelectionModal
        visible={paperModalVisible}
        onClose={() => setPaperModalVisible(false)}
        onSelect={handlePaperSelect}
      />
      <OrderSelectionModal
        visible={orderModalVisible}
        onClose={() => setOrderModalVisible(false)}
        onSelect={handleOrderSelect}
      />
    </SafeAreaView>
  );
}

const PaperSelectionModal = ({ visible, onClose, onSelect }: any) => {
  const [loading, setLoading] = useState<boolean>(true);
  const [allPapers, setAllPapers] = useState<PaperStock[]>([]);
  const [search, setSearch] = useState<string>("");
  useEffect(() => {
    if (visible) loadPapers();
  }, [visible]);
  const loadPapers = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("det_paper_stock_duplicate")
        .select("paper_code, paper_name, paper_url");
      if (data) setAllPapers(data as PaperStock[]);
    } catch (e) {
      Alert.alert("Error", "Failed to fetch paper stock.");
    } finally {
      setLoading(false);
    }
  };
  const filteredPapers = useMemo(
    () =>
      allPapers.filter(
        (p) =>
          p.paper_code.toLowerCase().includes(search.toLowerCase()) ||
          p.paper_name?.toLowerCase().includes(search.toLowerCase())
      ),
    [allPapers, search]
  );
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.modalContainer}>
        <View style={styles.modalHeader}>
          <TouchableOpacity onPress={onClose} style={styles.modalBack}>
            <MaterialIcons name="arrow-back" size={28} color="#555" />
          </TouchableOpacity>
          <Text style={styles.modalTitle}>Select Paper</Text>
        </View>
        <TextInput
          style={styles.modalSearch}
          placeholder="Search..."
          value={search}
          onChangeText={setSearch}
        />
        {loading ? (
          <View style={styles.centered}>
            <ActivityIndicator size="large" color="#1B98E0" />
          </View>
        ) : (
          <FlatList
            data={filteredPapers}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.modalItem}
                onPress={() => onSelect(item)}
              >
                <Image
                  style={styles.thumbnail}
                  source={{ uri: item.paper_url }}
                />
                <View style={styles.modalItemText}>
                  <Text style={styles.paperName}>
                    {item.paper_name || "N/A"}
                  </Text>
                  <Text style={styles.paperCode}>{item.paper_code}</Text>
                </View>
              </TouchableOpacity>
            )}
            keyExtractor={(item) => item.paper_code}
            contentContainerStyle={styles.modalList}
          />
        )}
      </SafeAreaView>
    </Modal>
  );
};

const OrderSelectionModal = ({ visible, onClose, onSelect }: any) => {
  const [loading, setLoading] = useState<boolean>(true);
  const [allOrders, setAllOrders] = useState<OrderPI[]>([]);
  const [search, setSearch] = useState<string>("");
  useEffect(() => {
    if (visible) loadOrders();
  }, [visible]);
  const loadOrders = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("pi_data")
        .select('pi_number, "party_name_&_address", pi_date, status')
        .in("status", ["Production", "Ready", "Hold"]);
      const stockOption: OrderPI = {
        pi_number: "Stock",
        "party_name_&_address": "For Stocking Purpose",
        pi_date: null,
        status: "Active",
      };
      if (data) setAllOrders([stockOption, ...(data as OrderPI[])]);
    } catch (e) {
      Alert.alert("Error", "Failed to fetch orders.");
    } finally {
      setLoading(false);
    }
  };
  const filteredOrders = useMemo(
    () =>
      allOrders.filter(
        (o) =>
          o.pi_number.toLowerCase().includes(search.toLowerCase()) ||
          (o["party_name_&_address"] || "")
            .toLowerCase()
            .includes(search.toLowerCase())
      ),
    [allOrders, search]
  );
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.modalContainer}>
        <View style={styles.modalHeader}>
          <TouchableOpacity onPress={onClose} style={styles.modalBack}>
            <MaterialIcons name="arrow-back" size={28} color="#555" />
          </TouchableOpacity>
          <Text style={styles.modalTitle}>Select Order (PI)</Text>
        </View>
        <TextInput
          style={styles.modalSearch}
          placeholder="Search..."
          value={search}
          onChangeText={setSearch}
        />
        {loading ? (
          <View style={styles.centered}>
            <ActivityIndicator size="large" color="#1B98E0" />
          </View>
        ) : (
          <FlatList
            data={filteredOrders}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.modalItem}
                onPress={() => onSelect(item)}
              >
                <View style={styles.iconContainer}>
                  <MaterialIcons
                    name={
                      item.pi_number === "Stock" ? "inventory" : "assignment"
                    }
                    size={28}
                    color={item.pi_number === "Stock" ? "#27ae60" : "#1B98E0"}
                  />
                </View>
                <View style={styles.modalItemText}>
                  <Text style={styles.orderPiNumber}>{item.pi_number}</Text>
                  <Text style={styles.orderPartyName}>
                    {item["party_name_&_address"] || "Unknown Party"}
                  </Text>
                </View>
              </TouchableOpacity>
            )}
            keyExtractor={(item) => item.pi_number}
            contentContainerStyle={styles.modalList}
          />
        )}
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f0f2f5" },
  scrollContent: { padding: 10 },
  centered: { flex: 1, justifyContent: "center", alignItems: "center" },
  card: {
    backgroundColor: "#fff",
    borderRadius: 12,
    marginBottom: 15,
    elevation: 2,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 1.5,
    overflow: "hidden",
  },
  cardContent: { padding: 16 },
  cardTitle: { fontSize: 18, fontWeight: "bold", color: "#13293D" },
  quickSetHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 16,
    paddingHorizontal: 16,
  },
  quickSetHeaderTextContainer: { flex: 1, marginRight: 10 },
  quickSetSummaryText: { fontSize: 15, color: "#555", marginTop: 4 },
  quickSetContent: { paddingHorizontal: 16, paddingBottom: 16 },
  label: { fontSize: 14, fontWeight: "600", color: "#333", marginBottom: 8 },
  segmentContainer: { marginBottom: 12 },
  segmentGroup: {
    flexDirection: "row",
    borderRadius: 8,
    backgroundColor: "#eee",
    overflow: "hidden",
  },
  segmentButton: {
    flex: 1,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentButtonActive: { backgroundColor: "#1B98E0", borderRadius: 8 },
  segmentButtonText: { fontSize: 14, fontWeight: "600", color: "#555" },
  segmentButtonTextActive: { color: "#fff" },
  horizontalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  dropdownButtonContainer: { marginBottom: 12 },
  dropdownButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#f5f5f5",
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 8,
    paddingVertical: 14,
    paddingHorizontal: 12,
  },
  dropdownButtonText: { fontSize: 16, color: "#333" },
  dropdownPlaceholder: { color: "#999" },
  textInput: {
    backgroundColor: "#f5f5f5",
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 8,
    paddingVertical: 14,
    paddingHorizontal: 12,
    fontSize: 16,
    color: "#333",
  },
  submitButton: {
    backgroundColor: "#1B98E0",
    borderRadius: 8,
    paddingVertical: 16,
    alignItems: "center",
    justifyContent: "center",
    elevation: 3,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    marginTop: 10,
  },
  submitButtonDisabled: { backgroundColor: "#9bcbe8" },
  submitButtonText: { fontSize: 18, fontWeight: "bold", color: "#fff" },
  modalContainer: {
    flex: 1,
    backgroundColor: "#f0f2f5",
    paddingTop: Platform.OS === "android" ? StatusBar.currentHeight : 0,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#ddd",
  },
  modalBack: { paddingRight: 15 },
  modalTitle: { fontSize: 20, fontWeight: "bold", color: "#13293D" },
  modalSearch: {
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 12,
    fontSize: 16,
    margin: 10,
  },
  modalList: { paddingHorizontal: 10 },
  modalItem: {
    flexDirection: "row",
    backgroundColor: "#fff",
    padding: 10,
    borderRadius: 8,
    marginBottom: 10,
    alignItems: "center",
    elevation: 1,
  },
  thumbnail: {
    width: 60,
    height: 60,
    borderRadius: 8,
    backgroundColor: "#eee",
  },
  iconContainer: {
    width: 50,
    height: 50,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#f5f5f5",
    borderRadius: 25,
  },
  modalItemText: { flex: 1, marginLeft: 12, justifyContent: "center" },
  paperName: { fontSize: 16, fontWeight: "600", color: "#333" },
  paperCode: { fontSize: 14, color: "#666", marginTop: 4 },
  orderPiNumber: { fontSize: 17, fontWeight: "bold", color: "#13293D" },
  orderPartyName: { fontSize: 14, color: "#555", marginTop: 2 },
});
