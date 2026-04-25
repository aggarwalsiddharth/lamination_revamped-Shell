import { Ionicons } from "@expo/vector-icons";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  UIManager,
  View,
} from "react-native";
import ProductionModal from "../../components/ProductionModal";
import { supabase } from "../../lib/supabase";

// Enable LayoutAnimation for Android
if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type PIItem = {
  id: number;
  pi_number: string;
  board_category: string;
  thickness: string;
  size: string;
  finish: string;
  grade: string;
  paper1_code: string;
  paper2_code: string;
  quantity: number;
  isExtra?: boolean;
};

type ProductionEntry = {
  id: number;
  created_at: string;
  press_number: number;
  total: number;
  grade: string;
  board_category: string;
  thickness: string;
  size: string;
  finish: string;
  paper1_code: string;
  paper2_code: string;
  shift: string;
  production_date: string;
};

type StockItem = {
  board_category: string;
  thickness: number;
  size: string;
  grade: string;
  finish: string;
  paper1_code: string | null;
  paper2_code: string | null;
  quantity: number;
  status: string;
};

// Interface for fetching paper ac stock
interface PaperStockData {
  paper_code: string;
  paper_name: string;
  ac_room_stock: number;
}

export default function ProductionEntryScreen() {
  const { piNumber } = useLocalSearchParams();
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<PIItem[]>([]);
  const [logs, setLogs] = useState<ProductionEntry[]>([]);
  const [stock, setStock] = useState<StockItem[]>([]);
  const [piData, setPiData] = useState<any>(null);

  const isStockOrder =
    typeof piNumber === "string" && piNumber.startsWith("STOCK-");

  // Master Data Options for Manual Specs
  const [configOptions, setConfigOptions] = useState<any>({
    categories: [],
    sizes: [],
    thicknesses: [],
    finishes: [],
    grades: [],
    papers: [],
  });

  // Modals State
  const [modalVisible, setModalVisible] = useState(false);
  const [extraModalVisible, setExtraModalVisible] = useState(false);
  const [notesModalVisible, setNotesModalVisible] = useState(false);
  const [selectedItem, setSelectedItem] = useState<PIItem | null>(null);
  const [editingLog, setEditingLog] = useState<ProductionEntry | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [noteText, setNoteText] = useState("");

  const [activeSelector, setActiveSelector] = useState<string | null>(null);
  const [selectorVisible, setSelectorVisible] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const [extraForm, setExtraForm] = useState({
    category: "",
    size: "",
    thickness: "",
    finish: "",
    grade: "A",
    paper1: "",
    paper2: "",
    pressNo: null as number | null,
    qty: "",
    bQty: "",
  });

  useEffect(() => {
    if (piNumber) {
      fetchData();
    }
  }, [piNumber]);

  const fetchData = async () => {
    try {
      const [
        itemsRes,
        logsRes,
        stockRes,
        piRes,
        catRes,
        szRes,
        thkRes,
        finRes,
        grdRes,
        pprRes,
      ] = await Promise.all([
        supabase.from("pi_items").select("*").eq("pi_number", piNumber),
        supabase
          .from("det_production_data_duplicate")
          .select("*")
          .eq("pi_number", piNumber),
        supabase.from("det_laminated_board_stock_duplicate").select("*"),
        supabase
          .from("pi_data")
          .select('pi_number, "party_name_&_address", notes')
          .eq("pi_number", piNumber)
          .maybeSingle(),
        supabase.from("board_categories_for_app_use").select("name"),
        supabase.from("sizes_for_app_use").select("name"),
        supabase.from("thicknesses_for_app_use").select("value"),
        supabase.from("finishes_for_app_use").select("name"),
        supabase.from("grades_for_app_use").select("name"),
        // Added ac_room_stock to fetch
        supabase
          .from("det_paper_stock_duplicate")
          .select("paper_code, paper_name, ac_room_stock"),
      ]);

      setItems(itemsRes.data || []);
      setLogs(logsRes.data || []);
      setStock(stockRes.data || []);

      if (isStockOrder) {
        setPiData({
          pi_number: piNumber,
          "party_name_&_address": "WAREHOUSE STOCK",
          notes: [],
        });
      } else {
        setPiData(piRes.data);
      }

      const options = {
        categories: catRes.data?.map((i) => i.name) || [],
        sizes: szRes.data?.map((i) => i.name) || [],
        thicknesses: thkRes.data?.map((i) => i.value.toString()) || [],
        finishes: finRes.data?.map((i) => i.name) || [],
        grades: grdRes.data?.map((i) => i.name) || ["A", "A2", "BLISTER"],
        papers: pprRes.data || [],
      };
      setConfigOptions(options);

      if (options.categories.length && !extraForm.category) {
        setExtraForm((prev) => ({
          ...prev,
          category: options.categories[0],
          thickness: options.thicknesses[0],
          size: options.sizes[0],
          finish: options.finishes[0],
        }));
      }
    } catch (e) {
      console.error(e);
      Alert.alert("Error", "Could not fetch data.");
    } finally {
      setLoading(false);
    }
  };

  const openLogModal = (item: PIItem) => {
    setSelectedItem(item);
    setEditingLog(null);
    setModalVisible(true);
  };

  const openEditLogModal = (item: PIItem, log: ProductionEntry) => {
    setSelectedItem(item);
    setEditingLog(log);
    setModalVisible(true);
  };

  const getISTShiftDetails = () => {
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

    // Shift logic: 8:30 AM to 8:30 PM is Day shift
    let shift =
      totalMinutes >= crossoverMin && totalMinutes < nightCrossoverMin
        ? "Day"
        : "Night";

    let prodDate = new Date(istYear, istMonth, istDay);
    if (totalMinutes < crossoverMin) {
      prodDate.setDate(prodDate.getDate() - 1);
    }

    const dateStr = `${prodDate.getFullYear()}-${String(
      prodDate.getMonth() + 1
    ).padStart(2, "0")}-${String(prodDate.getDate()).padStart(2, "0")}`;

    return { shift, dateStr };
  };

  const handleSaveProduction = async ({
    pressNo,
    prodQty,
    bGradeQty,
  }: {
    pressNo: number;
    prodQty: string;
    bGradeQty: string;
  }) => {
    if (!selectedItem) return;
    setIsSubmitting(true);
    try {
      const { shift, dateStr } = getISTShiftDetails();

      if (editingLog) {
        const updatedQty = editingLog.grade === "C" ? bGradeQty : prodQty;
        const { error } = await supabase
          .from("det_production_data_duplicate")
          .update({ press_number: pressNo, total: parseInt(updatedQty) })
          .eq("id", editingLog.id);
        if (error) throw error;
      } else {
        const goodQtyInt = parseInt(prodQty || "0");
        const bQtyInt = parseInt(bGradeQty || "0");

        if (goodQtyInt > 0) {
          await supabase.rpc("log_production_v2", {
            p_pi_number: piNumber as string,
            p_board_category: selectedItem.board_category,
            p_thickness: parseFloat(selectedItem.thickness),
            p_size: selectedItem.size,
            p_finish: selectedItem.finish,
            p_paper1_code: selectedItem.paper1_code,
            p_paper2_code: selectedItem.paper2_code,
            p_grade: selectedItem.grade,
            p_total: goodQtyInt,
            p_press_number: pressNo,
            p_production_date: dateStr,
            p_shift: shift,
            p_party_name: piData?.["party_name_&_address"] || "WAREHOUSE STOCK",
            p_pi_item_id: selectedItem.id,
          });
        }
        if (bQtyInt > 0) {
          await supabase.rpc("log_production_v2", {
            p_pi_number: piNumber as string,
            p_board_category: selectedItem.board_category,
            p_thickness: parseFloat(selectedItem.thickness),
            p_size: selectedItem.size,
            p_finish: selectedItem.finish,
            p_paper1_code: selectedItem.paper1_code,
            p_paper2_code: selectedItem.paper2_code,
            p_grade: "C",
            p_total: bQtyInt,
            p_press_number: pressNo,
            p_production_date: dateStr,
            p_shift: shift,
            p_party_name: piData?.["party_name_&_address"] || "WAREHOUSE STOCK",
            p_pi_item_id: selectedItem.id,
          });
        }
      }
      setModalVisible(false);
      fetchData();
    } catch (e) {
      Alert.alert("Error", "Failed to save production.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveExtraItem = async () => {
    const {
      category,
      thickness,
      size,
      finish,
      paper1,
      paper2,
      pressNo,
      qty,
      bQty,
      grade,
    } = extraForm;
    if (
      !category ||
      !thickness ||
      !size ||
      !paper1 ||
      !paper2 ||
      !pressNo ||
      !qty
    ) {
      Alert.alert("Incomplete", "Please fill all required fields.");
      return;
    }
    setIsSubmitting(true);
    try {
      const { shift, dateStr } = getISTShiftDetails();
      const goodQtyInt = parseInt(qty || "0");
      const bQtyInt = parseInt(bQty || "0");

      if (goodQtyInt > 0) {
        await supabase.rpc("log_production_v2", {
          p_pi_number: piNumber as string,
          p_board_category: category,
          p_thickness: parseFloat(thickness),
          p_size: size,
          p_finish: finish,
          p_paper1_code: paper1,
          p_paper2_code: paper2,
          p_grade: grade,
          p_total: goodQtyInt,
          p_press_number: pressNo,
          p_production_date: dateStr,
          p_shift: shift,
          p_party_name: piData?.["party_name_&_address"] || "WAREHOUSE STOCK",
        });
      }
      if (bQtyInt > 0) {
        await supabase.rpc("log_production_v2", {
          p_pi_number: piNumber as string,
          p_board_category: category,
          p_thickness: parseFloat(thickness),
          p_size: size,
          p_finish: finish,
          p_paper1_code: paper1,
          p_paper2_code: paper2,
          p_grade: "C",
          p_total: bQtyInt,
          p_press_number: pressNo,
          p_production_date: dateStr,
          p_shift: shift,
          p_party_name: piData?.["party_name_&_address"] || "WAREHOUSE STOCK",
        });
      }

      setExtraModalVisible(false);
      setExtraForm((prev) => ({ ...prev, qty: "", bQty: "" }));
      fetchData();
    } catch (e) {
      Alert.alert("Error", "Failed to save manual item.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveNote = async () => {
    if (!noteText.trim()) return;
    setIsSubmitting(true);
    try {
      const existingNotes = piData?.notes || [];
      const updatedNotes = [...existingNotes, noteText.trim()];
      const { error } = await supabase
        .from("pi_data")
        .update({ notes: updatedNotes })
        .eq("pi_number", piNumber);
      if (error) throw error;
      setNoteText("");
      fetchData();
    } catch (e) {
      Alert.alert("Error", "Failed to save note.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteProduction = async () => {
    if (!editingLog) return;
    Alert.alert(
      "Delete Entry",
      "Delete this production record and reverse stock levels?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            setIsSubmitting(true);
            try {
              const { error } = await supabase.rpc("delete_production_v2", {
                p_id: editingLog.id,
              });
              if (error) throw error;
              setModalVisible(false);
              fetchData();
            } catch (e) {
              Alert.alert("Error", "Failed to delete.");
            } finally {
              setIsSubmitting(false);
            }
          },
        },
      ]
    );
  };

  const combinedItems = useMemo(() => {
    const list: PIItem[] = [...items];
    logs.forEach((log) => {
      if (log.grade === "C") return;
      const exists = list.some(
        (item) =>
          item.board_category === log.board_category &&
          parseFloat(item.thickness) === parseFloat(log.thickness.toString()) &&
          item.size === log.size &&
          item.finish === log.finish &&
          item.grade === log.grade &&
          item.paper1_code === log.paper1_code &&
          item.paper2_code === log.paper2_code
      );
      if (!exists) {
        list.push({
          id: -Math.random(),
          pi_number: piNumber as string,
          board_category: log.board_category,
          thickness: log.thickness.toString(),
          size: log.size,
          finish: log.finish,
          grade: log.grade,
          paper1_code: log.paper1_code,
          paper2_code: log.paper2_code,
          quantity: 0,
          isExtra: true,
        });
      }
    });
    return list;
  }, [items, logs, piNumber]);

  const sections = useMemo(() => {
    const pending: PIItem[] = [];
    const completed: PIItem[] = [];
    combinedItems.forEach((item) => {
      const itemLogs = logs.filter(
        (l) =>
          l.board_category === item.board_category &&
          parseFloat(l.thickness.toString()) === parseFloat(item.thickness) &&
          l.size === item.size &&
          l.finish === item.finish &&
          l.grade === item.grade &&
          l.paper1_code === item.paper1_code &&
          l.paper2_code === item.paper2_code
      );
      const totalProduced = itemLogs.reduce(
        (acc, l) => acc + (l.grade !== "C" ? l.total : 0),
        0
      );
      if (
        (item.quantity > 0 && totalProduced >= item.quantity) ||
        (item.quantity === 0 && totalProduced > 0)
      ) {
        completed.push(item);
      } else {
        pending.push(item);
      }
    });
    return [
      {
        title: isStockOrder ? "Production Items" : "Pending Items",
        data: pending,
        isCompleted: false,
      },
      { title: "Completed Items", data: completed, isCompleted: true },
    ];
  }, [combinedItems, logs, isStockOrder]);

  const filteredExtraOptions = useMemo(() => {
    if (!activeSelector) return [];
    const query = searchQuery.toLowerCase();
    if (activeSelector === "paper1" || activeSelector === "paper2") {
      return configOptions.papers.filter(
        (p: any) =>
          (p.paper_code?.toLowerCase() || "").includes(query) ||
          (p.paper_name?.toLowerCase() || "").includes(query)
      );
    }
    const keyMap: any = {
      category: "categories",
      thickness: "thicknesses",
      size: "sizes",
      finish: "finishes",
      grade: "grades",
    };
    const list =
      configOptions[keyMap[activeSelector] || activeSelector + "s"] || [];
    return list.filter((i: string) => (i?.toLowerCase() || "").includes(query));
  }, [activeSelector, searchQuery, configOptions]);

  const renderItem = ({ item }: { item: PIItem }) => {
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

    const matchingStockEntries = stock.filter(
      (s) =>
        s.board_category === item.board_category &&
        parseFloat(s.thickness.toString()) === parseFloat(item.thickness) &&
        s.size === item.size &&
        s.finish === item.finish &&
        s.paper1_code === item.paper1_code &&
        s.paper2_code === item.paper2_code &&
        s.grade === item.grade
    );

    const totalStock = matchingStockEntries.reduce(
      (acc, curr) => acc + curr.quantity,
      0
    );
    const freeStock = matchingStockEntries
      .filter((s) => s.status === "FREE")
      .reduce((acc, curr) => acc + curr.quantity, 0);

    const totalGoodProduced = itemLogs.reduce(
      (acc, l) => acc + (l.grade !== "C" ? l.total : 0),
      0
    );
    const isCompleted =
      item.quantity > 0
        ? totalGoodProduced >= item.quantity
        : totalGoodProduced > 0;

    // PAPER STOCK CALCULATIONS
    const p1Meta = configOptions.papers.find(
      (p: PaperStockData) => p.paper_code === item.paper1_code
    );
    const p2Meta = configOptions.papers.find(
      (p: PaperStockData) => p.paper_code === item.paper2_code
    );
    const isBSL = item.paper1_code === item.paper2_code;
    const remainingToProduce = Math.max(0, item.quantity - totalGoodProduced);

    return (
      <View style={[styles.itemCard, isCompleted && styles.itemCardCompleted]}>
        <View style={styles.cardMain}>
          <View style={styles.cardLeft}>
            <View style={styles.badgeRow}>
              <Text
                style={[styles.catBadge, isCompleted && styles.completedBadge]}
              >
                {item.board_category}
              </Text>
              <Text style={styles.thickBadge}>{item.thickness}mm</Text>
              {item.isExtra && !isStockOrder && (
                <View style={styles.extraBadge}>
                  <Text style={styles.extraBadgeText}>EXTRA</Text>
                </View>
              )}
            </View>
            <Text style={styles.itemTitle} numberOfLines={1}>
              {item.paper1_code === item.paper2_code
                ? `${item.paper1_code} BSL`
                : `${item.paper1_code} / ${item.paper2_code}`}
            </Text>
            <Text style={styles.paperText}>
              {item.size} • {item.finish} • {item.grade}
            </Text>
          </View>

          {/* ADDED: PAPER AC ROOM STOCK BADGES */}
          <View style={styles.paperStockColumn}>
            <View style={[styles.stockBadge, styles.paperStockBadge]}>
              <Text style={styles.stockLabel}>
                {isBSL ? "AC ROOM" : "P1 AC"}
              </Text>
              <Text
                style={[
                  styles.stockValue,
                  (p1Meta?.ac_room_stock || 0) < remainingToProduce &&
                    styles.lowStockText,
                ]}
              >
                {p1Meta?.ac_room_stock ?? "-"}
              </Text>
            </View>
            {!isBSL && (
              <View
                style={[
                  styles.stockBadge,
                  styles.paperStockBadge,
                  { marginTop: 4 },
                ]}
              >
                <Text style={styles.stockLabel}>P2 AC</Text>
                <Text
                  style={[
                    styles.stockValue,
                    (p2Meta?.ac_room_stock || 0) < remainingToProduce &&
                      styles.lowStockText,
                  ]}
                >
                  {p2Meta?.ac_room_stock ?? "-"}
                </Text>
              </View>
            )}
          </View>

          <View style={styles.stockColumn}>
            <View
              style={[
                styles.stockBadge,
                totalStock > 0
                  ? styles.stockBadgeActive
                  : styles.stockBadgeEmpty,
              ]}
            >
              <Text style={styles.stockLabel}>TOTAL</Text>
              <Text style={styles.stockValue}>{totalStock}</Text>
            </View>
            <View
              style={[
                styles.stockBadge,
                freeStock > 0
                  ? styles.freeStockBadgeActive
                  : styles.stockBadgeEmpty,
              ]}
            >
              <Text style={styles.stockLabel}>FREE</Text>
              <Text
                style={[
                  styles.stockValue,
                  freeStock > 0 && { color: "#6366F1" },
                ]}
              >
                {freeStock}
              </Text>
            </View>
          </View>

          <View style={styles.cardCenter}>
            {itemLogs.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.logsIconList}
              >
                {itemLogs.map((log) => {
                  const formattedDate = new Date(
                    log.production_date
                  ).toLocaleDateString("en-GB", {
                    day: "2-digit",
                    month: "short",
                  });
                  return (
                    <TouchableOpacity
                      key={log.id}
                      style={[
                        styles.logIconCard,
                        log.grade === "C" && {
                          borderColor: "#F59E0B",
                          backgroundColor: "#FFFBEB",
                        },
                      ]}
                      onPress={() => openEditLogModal(item, log)}
                    >
                      <View
                        style={[
                          styles.logPressHeader,
                          log.grade === "C" && { backgroundColor: "#F59E0B" },
                        ]}
                      >
                        <Text style={styles.logPressText}>
                          {log.grade === "C"
                            ? "B-GRADE"
                            : `Press-${log.press_number}`}
                        </Text>
                      </View>
                      <View style={styles.logQtyContainer}>
                        <Text
                          style={[
                            styles.logQty,
                            log.grade === "C" && { color: "#B45309" },
                          ]}
                        >
                          {log.total}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.logDateFooter,
                          log.grade === "C" && { backgroundColor: "#F59E0B" },
                        ]}
                      >
                        <Text style={styles.logDateText}>
                          {formattedDate} • {log.shift.toUpperCase()}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            ) : (
              <View style={styles.noLogsPlaceholder}>
                <Text style={styles.noLogsText}>No logs</Text>
              </View>
            )}
          </View>
          <TouchableOpacity
            style={[
              styles.actionBlock,
              isCompleted && styles.actionBlockCompleted,
            ]}
            onPress={() => openLogModal(item)}
            activeOpacity={0.7}
          >
            <View style={styles.qtyContainer}>
              <Text
                style={[styles.qtyMain, isCompleted && styles.qtyCompletedText]}
              >
                {totalGoodProduced}
              </Text>
              {item.quantity > 0 && (
                <Text style={styles.qtyTotal}>/{item.quantity}</Text>
              )}
            </View>
            <Ionicons
              name={isCompleted ? "checkmark-circle" : "add-circle"}
              size={22}
              color={isCompleted ? "#10B981" : "#0F172A"}
            />
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const notesCount = piData?.notes?.length || 0;

  return (
    <SafeAreaView style={styles.container}>
      <Stack.Screen
        options={{
          title: isStockOrder ? "Shift Stock" : (piNumber as string),
          headerRight: () => (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
                marginRight: 10,
              }}
            >
              {!isStockOrder && (
                <TouchableOpacity
                  style={[
                    styles.headerActionBtn,
                    { backgroundColor: "#F8FAFC" },
                  ]}
                  onPress={() => setNotesModalVisible(true)}
                >
                  <View style={styles.notesButtonContent}>
                    <Ionicons
                      name="chatbox-ellipses-outline"
                      size={16}
                      color="#475569"
                    />
                    {notesCount > 0 && (
                      <View style={styles.noteBadge}>
                        <Text style={styles.noteBadgeText}>{notesCount}</Text>
                      </View>
                    )}
                  </View>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={[styles.headerActionBtn, { backgroundColor: "#6366F1" }]}
                activeOpacity={0.7}
                onPress={() => setExtraModalVisible(true)}
              >
                <Ionicons name="add" size={18} color="#fff" />
              </TouchableOpacity>
              <TouchableOpacity onPress={fetchData}>
                <Ionicons name="refresh" size={20} color="#fff" />
              </TouchableOpacity>
            </View>
          ),
        }}
      />

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator color="#0F172A" />
        </View>
      ) : (
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
        >
          {sections.map((section) => (
            <View key={section.title} style={sectionStyles.sectionContainer}>
              {section.data.length > 0 && (
                <>
                  <View style={sectionStyles.sectionHeader}>
                    <Text
                      style={[
                        sectionStyles.sectionTitle,
                        section.isCompleted &&
                          sectionStyles.sectionTitleCompleted,
                      ]}
                    >
                      {section.title.toUpperCase()}
                    </Text>
                    <View
                      style={[
                        sectionStyles.sectionCount,
                        section.isCompleted &&
                          sectionStyles.sectionCountCompleted,
                      ]}
                    >
                      <Text style={sectionStyles.sectionCountText}>
                        {section.data.length}
                      </Text>
                    </View>
                  </View>
                  {section.data.map((item) => (
                    <React.Fragment key={item.id}>
                      {renderItem({ item })}
                    </React.Fragment>
                  ))}
                </>
              )}
            </View>
          ))}
          {combinedItems.length === 0 && (
            <View style={styles.emptyCenter}>
              <Ionicons name="cube-outline" size={48} color="#CBD5E1" />
              <Text style={styles.emptyText}>
                No items found. Click '+' to add manual spec.
              </Text>
            </View>
          )}
        </ScrollView>
      )}

      <ProductionModal
        visible={modalVisible}
        onClose={() => setModalVisible(false)}
        selectedItem={selectedItem}
        isSubmitting={isSubmitting}
        onSave={handleSaveProduction}
        onDelete={handleDeleteProduction}
        initialData={
          editingLog
            ? {
                id: editingLog.id,
                pressNo: editingLog.press_number,
                qty: editingLog.total.toString(),
                isBGrade: editingLog.grade === "C",
              }
            : null
        }
      />

      <Modal visible={notesModalVisible} animationType="slide" transparent>
        <View style={styles.manualModalOverlay}>
          <View style={styles.manualModalContent}>
            <View style={styles.manualModalHeader}>
              <View>
                <Text style={styles.manualModalTitle}>Order Notes</Text>
                <Text style={styles.manualModalSubtitle}>PI: {piNumber}</Text>
              </View>
              <TouchableOpacity onPress={() => setNotesModalVisible(false)}>
                <Ionicons name="close" size={24} color="#94A3B8" />
              </TouchableOpacity>
            </View>
            <View style={{ flex: 1 }}>
              <ScrollView contentContainerStyle={{ paddingBottom: 20 }}>
                {(piData?.notes || []).length > 0 ? (
                  piData.notes.map((note: string, idx: number) => (
                    <View key={idx} style={styles.noteCard}>
                      <Text style={styles.noteText}>{note}</Text>
                    </View>
                  ))
                ) : (
                  <View style={styles.emptyNotes}>
                    <Ionicons
                      name="document-text-outline"
                      size={32}
                      color="#E2E8F0"
                    />
                    <Text style={styles.emptyNotesText}>
                      No notes recorded.
                    </Text>
                  </View>
                )}
              </ScrollView>
            </View>
            <KeyboardAvoidingView
              behavior={Platform.OS === "ios" ? "padding" : "height"}
            >
              <View style={styles.noteInputContainer}>
                <TextInput
                  style={styles.noteInput}
                  placeholder="Type a note..."
                  multiline
                  value={noteText}
                  onChangeText={setNoteText}
                />
                <TouchableOpacity
                  style={[
                    styles.noteSubmitBtn,
                    !noteText.trim() && { opacity: 0.5 },
                  ]}
                  onPress={handleSaveNote}
                  disabled={isSubmitting || !noteText.trim()}
                >
                  {isSubmitting ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <Ionicons name="send" size={18} color="#fff" />
                  )}
                </TouchableOpacity>
              </View>
            </KeyboardAvoidingView>
          </View>
        </View>
      </Modal>

      <Modal visible={extraModalVisible} animationType="slide" transparent>
        <View style={styles.manualModalOverlay}>
          <View style={styles.manualModalContent}>
            <View style={styles.manualModalHeader}>
              <View>
                <Text style={styles.manualModalTitle}>Add Board Spec</Text>
                <Text style={styles.manualModalSubtitle}>
                  Log production for a new board type
                </Text>
              </View>
              <TouchableOpacity onPress={() => setExtraModalVisible(false)}>
                <Ionicons name="close" size={24} color="#94A3B8" />
              </TouchableOpacity>
            </View>
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 30 }}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.manualFormCard}>
                <Text style={styles.manualCardHeader}>BOARD SPECS</Text>
                <View style={styles.manualRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.manualSelectorLabel}>Category</Text>
                    <TouchableOpacity
                      style={styles.manualSelectorBtn}
                      onPress={() => {
                        setActiveSelector("category");
                        setSelectorVisible(true);
                      }}
                    >
                      <Text style={styles.manualSelectorValue}>
                        {extraForm.category || "Select"}
                      </Text>
                      <Ionicons name="chevron-down" size={14} color="#64748B" />
                    </TouchableOpacity>
                  </View>
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={styles.manualSelectorLabel}>Thickness</Text>
                    <TouchableOpacity
                      style={styles.manualSelectorBtn}
                      onPress={() => {
                        setActiveSelector("thickness");
                        setSelectorVisible(true);
                      }}
                    >
                      <Text style={styles.manualSelectorValue}>
                        {extraForm.thickness || "Select"}
                      </Text>
                      <Ionicons name="chevron-down" size={14} color="#64748B" />
                    </TouchableOpacity>
                  </View>
                </View>
                <View style={styles.manualRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.manualSelectorLabel}>Size</Text>
                    <TouchableOpacity
                      style={styles.manualSelectorBtn}
                      onPress={() => {
                        setActiveSelector("size");
                        setSelectorVisible(true);
                      }}
                    >
                      <Text style={styles.manualSelectorValue}>
                        {extraForm.size || "Select"}
                      </Text>
                      <Ionicons name="chevron-down" size={14} color="#64748B" />
                    </TouchableOpacity>
                  </View>
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={styles.manualSelectorLabel}>Finish</Text>
                    <TouchableOpacity
                      style={styles.manualSelectorBtn}
                      onPress={() => {
                        setActiveSelector("finish");
                        setSelectorVisible(true);
                      }}
                    >
                      <Text style={styles.manualSelectorValue}>
                        {extraForm.finish || "Select"}
                      </Text>
                      <Ionicons name="chevron-down" size={14} color="#64748B" />
                    </TouchableOpacity>
                  </View>
                </View>
                <Text style={styles.manualSelectorLabel}>Top Paper</Text>
                <TouchableOpacity
                  style={styles.manualSelectorBtn}
                  onPress={() => {
                    setActiveSelector("paper1");
                    setSelectorVisible(true);
                  }}
                >
                  <Text style={styles.manualSelectorValue}>
                    {extraForm.paper1 || "Select Paper"}
                  </Text>
                  <Ionicons name="chevron-down" size={14} color="#64748B" />
                </TouchableOpacity>
                <View style={{ height: 10 }} />
                <Text style={styles.manualSelectorLabel}>Bottom Paper</Text>
                <TouchableOpacity
                  style={styles.manualSelectorBtn}
                  onPress={() => {
                    setActiveSelector("paper2");
                    setSelectorVisible(true);
                  }}
                >
                  <Text style={styles.manualSelectorValue}>
                    {extraForm.paper2 || "Select Paper"}
                  </Text>
                  <Ionicons name="chevron-down" size={14} color="#64748B" />
                </TouchableOpacity>
                <View style={{ height: 10 }} />
                <Text style={styles.manualSelectorLabel}>Grade</Text>
                <TouchableOpacity
                  style={styles.manualSelectorBtn}
                  onPress={() => {
                    setActiveSelector("grade");
                    setSelectorVisible(true);
                  }}
                >
                  <Text style={styles.manualSelectorValue}>
                    {extraForm.grade || "Select Grade"}
                  </Text>
                  <Ionicons name="chevron-down" size={14} color="#64748B" />
                </TouchableOpacity>
              </View>
              <View style={styles.manualFormCard}>
                <Text style={styles.manualCardHeader}>SELECT PRESS</Text>
                <View style={styles.pressGrid}>
                  {[1, 2, 3, 4].map((num) => (
                    <TouchableOpacity
                      key={num}
                      style={[
                        styles.pressTab,
                        extraForm.pressNo === num && styles.pressTabActive,
                      ]}
                      onPress={() =>
                        setExtraForm({ ...extraForm, pressNo: num })
                      }
                    >
                      <Text
                        style={[
                          styles.pressTabText,
                          extraForm.pressNo === num &&
                            styles.pressTabTextActive,
                        ]}
                      >
                        Press-{num}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <View style={styles.manualRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.manualSelectorLabel}>QUANTITY</Text>
                    <TextInput
                      style={styles.manualInput}
                      placeholder="0"
                      keyboardType="number-pad"
                      value={extraForm.qty}
                      onChangeText={(v) =>
                        setExtraForm({ ...extraForm, qty: v })
                      }
                    />
                  </View>
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={styles.manualSelectorLabel}>B-GRADE</Text>
                    <TextInput
                      style={styles.manualInput}
                      placeholder="0"
                      keyboardType="number-pad"
                      value={extraForm.bQty}
                      onChangeText={(v) =>
                        setExtraForm({ ...extraForm, bQty: v })
                      }
                    />
                  </View>
                </View>
              </View>
              <TouchableOpacity
                style={[
                  styles.manualSubmitBtn,
                  isSubmitting && { opacity: 0.5 },
                ]}
                onPress={handleSaveExtraItem}
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.manualSubmitBtnText}>Log Production</Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>

        <Modal visible={selectorVisible} animationType="fade" transparent>
          <View style={styles.selectorOverlay}>
            <View style={styles.selectorContent}>
              <View style={styles.selectorHeader}>
                <Text style={styles.selectorTitle}>
                  Select {activeSelector?.toUpperCase()}
                </Text>
                <TouchableOpacity onPress={() => setSelectorVisible(false)}>
                  <Ionicons name="close-circle" size={24} color="#0F172A" />
                </TouchableOpacity>
              </View>
              <TextInput
                style={styles.selectorSearch}
                placeholder="Search..."
                value={searchQuery}
                onChangeText={setSearchQuery}
                autoFocus
              />
              <FlatList
                data={filteredExtraOptions}
                keyExtractor={(_, idx) => idx.toString()}
                renderItem={({ item }) => {
                  const isPaper =
                    activeSelector === "paper1" || activeSelector === "paper2";
                  const label = isPaper ? item.paper_code : item;
                  const subLabel = isPaper ? item.paper_name : null;
                  return (
                    <TouchableOpacity
                      style={styles.selectorItem}
                      onPress={() => {
                        setExtraForm({
                          ...extraForm,
                          [activeSelector as string]: label,
                        });
                        setSelectorVisible(false);
                      }}
                    >
                      <View>
                        <Text style={styles.selectorItemText}>{label}</Text>
                        {subLabel && (
                          <Text style={styles.selectorSubText}>{subLabel}</Text>
                        )}
                      </View>
                    </TouchableOpacity>
                  );
                }}
              />
            </View>
          </View>
        </Modal>
      </Modal>
    </SafeAreaView>
  );
}

const sectionStyles = StyleSheet.create({
  sectionContainer: { marginBottom: 20 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
    paddingHorizontal: 4,
    gap: 8,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: "800",
    color: "#64748B",
    letterSpacing: 1,
  },
  sectionTitleCompleted: { color: "#10B981" },
  sectionCount: {
    backgroundColor: "#E2E8F0",
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 10,
  },
  sectionCountCompleted: { backgroundColor: "#DCFCE7" },
  sectionCountText: { fontSize: 10, fontWeight: "700", color: "#475569" },
});

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F9FAFB" },
  centered: { flex: 1, justifyContent: "center", alignItems: "center" },
  scrollView: { flex: 1 },
  scrollContent: { padding: 12, paddingBottom: 60 },
  headerActionBtn: {
    width: 36,
    height: 36,
    borderRadius: 8,
    justifyContent: "center",
    alignItems: "center",
  },
  notesButtonContent: { flexDirection: "row", alignItems: "center" },
  noteBadge: {
    backgroundColor: "#EF4444",
    borderRadius: 8,
    width: 14,
    height: 14,
    justifyContent: "center",
    alignItems: "center",
    position: "absolute",
    top: -4,
    right: -4,
  },
  noteBadgeText: { color: "#fff", fontSize: 8, fontWeight: "900" },
  itemCard: {
    backgroundColor: "#fff",
    borderRadius: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    elevation: 1,
    overflow: "hidden",
  },
  itemCardCompleted: {
    backgroundColor: "#F0FDF4",
    borderColor: "#BBF7D0",
    opacity: 0.95,
  },
  cardMain: { flexDirection: "row", alignItems: "center", minHeight: 95 },
  cardLeft: { flex: 1.1, paddingLeft: 12, paddingVertical: 10 },
  paperStockColumn: {
    width: 60,
    paddingVertical: 10,
    gap: 4,
    marginRight: 4,
  },
  stockColumn: {
    width: 100,
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    gap: 4,
    paddingRight: 4,
  },
  cardCenter: {
    flex: 2.2,
    paddingHorizontal: 2,
    justifyContent: "center",
    paddingVertical: 10,
  },
  actionBlock: {
    width: 75,
    alignSelf: "stretch",
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#F1F5F9",
    borderLeftWidth: 1,
    borderLeftColor: "#E2E8F0",
  },
  actionBlockCompleted: {
    backgroundColor: "#DCFCE7",
    borderLeftColor: "#BBF7D0",
  },
  badgeRow: { flexDirection: "row", marginBottom: 2, flexWrap: "wrap", gap: 4 },
  catBadge: {
    backgroundColor: "#EFF6FF",
    color: "#2563EB",
    fontSize: 8,
    fontWeight: "800",
    paddingVertical: 1,
    paddingHorizontal: 4,
    borderRadius: 4,
  },
  completedBadge: { backgroundColor: "#DCFCE7", color: "#15803D" },
  thickBadge: {
    backgroundColor: "#F1F5F9",
    color: "#475569",
    fontSize: 8,
    fontWeight: "800",
    paddingVertical: 1,
    paddingHorizontal: 4,
    borderRadius: 4,
  },
  extraBadge: {
    backgroundColor: "#FEF3C7",
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  extraBadgeText: { fontSize: 7, fontWeight: "900", color: "#B45309" },
  itemTitle: { fontSize: 12, fontWeight: "700", color: "#0F172A" },
  paperText: { fontSize: 9, color: "#64748B", marginTop: 1 },
  stockBadge: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  paperStockBadge: {
    backgroundColor: "#F8FAFC",
    borderColor: "#E2E8F0",
  },
  stockBadgeActive: { backgroundColor: "#F0F9FF", borderColor: "#BAE6FD" },
  freeStockBadgeActive: { backgroundColor: "#EEF2FF", borderColor: "#C7D2FE" },
  stockBadgeEmpty: { backgroundColor: "#F8FAFC", borderColor: "#F1F5F9" },
  stockLabel: {
    fontSize: 6,
    fontWeight: "900",
    color: "#64748B",
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  stockValue: { fontSize: 11, fontWeight: "900", color: "#0F172A" },
  lowStockText: { color: "#EF4444" },
  logsIconList: { gap: 6, alignItems: "center" },
  logIconCard: {
    minWidth: 70,
    backgroundColor: "#fff",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    alignItems: "center",
    overflow: "hidden",
  },
  logPressHeader: {
    width: "100%",
    backgroundColor: "#0F172A",
    paddingVertical: 3,
    alignItems: "center",
  },
  logPressText: {
    color: "#fff",
    fontSize: 7,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  logQtyContainer: { paddingVertical: 6, alignItems: "center" },
  logQty: { fontSize: 13, fontWeight: "900", color: "#1E293B" },
  logDateFooter: {
    width: "100%",
    backgroundColor: "#0F172A",
    paddingVertical: 2,
    alignItems: "center",
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.1)",
  },
  logDateText: { fontSize: 6, fontWeight: "800", color: "#94A3B8" },
  noLogsPlaceholder: { opacity: 0.3 },
  noLogsText: { fontSize: 9, fontStyle: "italic", color: "#94A3B8" },
  qtyContainer: {
    flexDirection: "row",
    alignItems: "baseline",
    marginBottom: 4,
  },
  qtyMain: { fontSize: 18, fontWeight: "800", color: "#0F172A" },
  qtyCompletedText: { color: "#10B981" },
  qtyTotal: { fontSize: 11, fontWeight: "600", color: "#64748B" },
  emptyCenter: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 100,
    padding: 40,
  },
  emptyText: {
    marginTop: 16,
    color: "#94A3B8",
    fontSize: 14,
    textAlign: "center",
    fontWeight: "500",
  },
  noteCard: {
    flexDirection: "row",
    backgroundColor: "#F8FAFC",
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    borderLeftWidth: 4,
    borderLeftColor: "#6366F1",
  },
  noteText: { fontSize: 14, color: "#1E293B", flex: 1, lineHeight: 20 },
  emptyNotes: { alignItems: "center", marginTop: 40, gap: 10 },
  emptyNotesText: { color: "#94A3B8", fontSize: 13 },
  noteInputContainer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    paddingTop: 15,
    paddingBottom: Platform.OS === "ios" ? 20 : 0,
  },
  noteInput: {
    flex: 1,
    backgroundColor: "#F8FAFC",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 12,
    maxHeight: 100,
    fontSize: 14,
    color: "#1E293B",
  },
  noteSubmitBtn: {
    width: 44,
    height: 44,
    backgroundColor: "#6366F1",
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
  },
  manualModalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.6)",
    justifyContent: "flex-end",
  },
  manualModalContent: {
    backgroundColor: "#fff",
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    padding: 20,
    height: "90%",
  },
  manualModalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 20,
  },
  manualModalTitle: { fontSize: 20, fontWeight: "800", color: "#0F172A" },
  manualModalSubtitle: { fontSize: 12, color: "#64748B" },
  manualFormCard: {
    backgroundColor: "#F8FAFC",
    borderRadius: 16,
    padding: 16,
    marginBottom: 15,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  manualCardHeader: {
    fontSize: 9,
    fontWeight: "900",
    color: "#94A3B8",
    marginBottom: 10,
  },
  manualRow: { flexDirection: "row", marginBottom: 10 },
  manualSelectorLabel: {
    fontSize: 10,
    fontWeight: "700",
    color: "#64748B",
    marginBottom: 4,
  },
  manualSelectorBtn: {
    height: 40,
    backgroundColor: "#fff",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    justifyContent: "space-between",
  },
  manualSelectorValue: { fontSize: 13, fontWeight: "600", color: "#1E293B" },
  manualInput: {
    height: 44,
    backgroundColor: "#fff",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    paddingHorizontal: 10,
    fontSize: 16,
    fontWeight: "700",
    textAlign: "center",
  },
  manualSubmitBtn: {
    height: 54,
    backgroundColor: "#0F172A",
    borderRadius: 14,
    justifyContent: "center",
    alignItems: "center",
    marginTop: 10,
  },
  manualSubmitBtnText: { color: "#fff", fontSize: 16, fontWeight: "800" },
  pressGrid: { flexDirection: "row", gap: 10, marginBottom: 15 },
  pressTab: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#fff",
    justifyContent: "center",
    alignItems: "center",
  },
  pressTabActive: { backgroundColor: "#0F172A", borderColor: "#0F172A" },
  pressTabText: { fontSize: 14, fontWeight: "700", color: "#64748B" },
  pressTabTextActive: { color: "#fff" },
  selectorOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    padding: 20,
  },
  selectorContent: {
    backgroundColor: "#fff",
    borderRadius: 20,
    height: "70%",
    padding: 20,
  },
  selectorHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 15,
  },
  selectorTitle: { fontWeight: "800", fontSize: 16 },
  selectorSearch: {
    height: 44,
    backgroundColor: "#F1F5F9",
    borderRadius: 10,
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  selectorItem: {
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  selectorItemText: { fontSize: 15, fontWeight: "600" },
  selectorSubText: { fontSize: 11, color: "#64748B" },
});
