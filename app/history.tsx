import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import * as Print from "expo-print";
import { Stack, useLocalSearchParams } from "expo-router";
import * as Sharing from "expo-sharing";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { supabase } from "../lib/supabase";

type ProductionLog = {
  id: number;
  created_at: string;
  pi_number: string;
  party_name: string | null;
  board_category: string;
  thickness: string;
  size: string;
  finish: string;
  paper1_code: string;
  paper2_code: string;
  grade: string;
  total: number;
  press_number: number;
  shift: string;
  production_date: string;
};

const LogEntry = ({ item }: { item: ProductionLog }) => (
  <View style={styles.entryRow}>
    <View style={styles.leftColumn}>
      <View style={styles.rowHeader}>
        <Text style={styles.designText}>
          {item.paper1_code || "None"} / {item.paper2_code || "None"}
        </Text>

        {/* Finish Badge */}
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{item.finish}</Text>
        </View>

        {/* Dynamic Grade Badge */}
        <View
          style={[
            styles.badge,
            { backgroundColor: item.grade === "C" ? "#FEF3C7" : "#F1F5F9" },
          ]}
        >
          <Text
            style={[
              styles.badgeText,
              { color: item.grade === "C" ? "#B45309" : "#475569" },
            ]}
          >
            {item.grade === "C" ? "B-GRADE" : `${item.grade} GRADE`}
          </Text>
        </View>
      </View>

      <View style={styles.paperRow}>
        <Text style={styles.paperText}>
          {item.board_category} {item.thickness}mm ({item.size})
        </Text>
      </View>

      <View style={styles.rowFooter}>
        <Text style={styles.piText} numberOfLines={1}>
          <Text style={{ fontWeight: "bold" }}>PI: {item.pi_number}</Text>
          {item.party_name ? ` • ${item.party_name}` : ""}
        </Text>
        <Text style={styles.metaText}>
          {item.production_date} | Press {item.press_number} | {item.shift}
        </Text>
      </View>
    </View>

    <View style={styles.rightColumn}>
      <View
        style={[
          styles.qtyHighlight,
          item.grade === "C" && { backgroundColor: "#F59E0B" },
        ]}
      >
        <Text style={styles.qtyHighlightLabel}>
          {item.grade === "C" ? "B-Grade" : "Total"}
        </Text>
        <Text style={styles.qtyHighlightValue}>{item.total}</Text>
      </View>
    </View>
  </View>
);

export default function HistoryScreen() {
  const params = useLocalSearchParams();
  const [loading, setLoading] = useState(false);
  const [logs, setLogs] = useState<ProductionLog[]>([]);

  // Filters State
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [selectedShift, setSelectedShift] = useState<"Day" | "Night" | "All">(
    "All"
  );
  const [selectedPress, setSelectedPress] = useState<
    "01" | "02" | "03" | "04" | "All"
  >("All");
  const [piFilter, setPiFilter] = useState("");

  // Handle incoming parameters from Dashboard
  useEffect(() => {
    if (params.date) {
      setSelectedDate(new Date(params.date as string));
    }
    if (params.shift) {
      setSelectedShift(params.shift as any);
    }
    if (params.press) {
      const p = params.press as string;
      const formatted = p.length === 1 ? `0${p}` : p;
      setSelectedPress(formatted as any);
    }
  }, [params.date, params.shift, params.press]);

  // Fetch data whenever filters change
  useEffect(() => {
    const timer = setTimeout(() => {
      fetchHistory();
    }, 400);
    return () => clearTimeout(timer);
  }, [selectedDate, selectedShift, selectedPress, piFilter]);

  const fetchHistory = async () => {
    setLoading(true);
    try {
      let query = supabase
        .from("det_production_data_duplicate")
        .select("*")
        .order("created_at", { ascending: false });

      if (piFilter.trim() !== "") {
        query = query.ilike("pi_number", `%${piFilter}%`);
      } else {
        const dateStr = selectedDate.toISOString().split("T")[0];
        query = query.eq("production_date", dateStr);
      }

      if (selectedShift !== "All") {
        query = query.eq("shift", selectedShift);
      }

      if (selectedPress !== "All") {
        query = query.eq("press_number", parseInt(selectedPress));
      }

      const { data, error } = await query;
      if (error) throw error;
      setLogs((data as ProductionLog[]) || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const changeDate = (days: number) => {
    const newDate = new Date(selectedDate);
    newDate.setDate(selectedDate.getDate() + days);
    setSelectedDate(newDate);
    if (piFilter) setPiFilter("");
  };

  const generatePdf = async () => {
    if (logs.length === 0) return;

    // Calculate Summary Data
    const summary = logs.reduce(
      (acc, log) => {
        const pressKey = `p${log.press_number}`;
        if (!acc[pressKey]) acc[pressKey] = { good: 0, bGrade: 0 };

        if (log.grade === "C") {
          acc[pressKey].bGrade += log.total;
          acc.totalBGrade += log.total;
        } else {
          acc[pressKey].good += log.total;
          acc.totalGood += log.total;
        }
        return acc;
      },
      {
        p1: { good: 0, bGrade: 0 },
        p2: { good: 0, bGrade: 0 },
        p3: { good: 0, bGrade: 0 },
        p4: { good: 0, bGrade: 0 },
        totalGood: 0,
        totalBGrade: 0,
      }
    );

    const getQualityPercent = (good: number, bGrade: number) => {
      const total = good + bGrade;
      if (total === 0) return "0%";
      return `${((good / total) * 100).toFixed(1)}%`;
    };

    try {
      const htmlContent = `
        <html>
          <head>
            <style>
              body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; padding: 30px; color: #1e293b; background-color: #ffffff; }
              .header { text-align: center; margin-bottom: 30px; border-bottom: 2px solid #0f172a; padding-bottom: 20px; }
              .header h1 { margin: 0; color: #0f172a; font-size: 28px; letter-spacing: -0.5px; }
              .header p { margin: 5px 0 0; color: #64748b; font-weight: 600; font-size: 14px; }
              
              .section-title { font-size: 13px; font-weight: 800; color: #0f172a; margin: 30px 0 12px; text-transform: uppercase; letter-spacing: 1.5px; display: flex; align-items: center; }
              .section-title::after { content: ""; flex: 1; height: 1px; background: #e2e8f0; margin-left: 15px; }
              
              .summary-table { width: 100%; border-collapse: separate; border-spacing: 0; background: #fff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; }
              .summary-table th { background: #0f172a; color: #fff; padding: 14px 12px; text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; }
              .summary-table td { padding: 14px 12px; border-bottom: 1px solid #f1f5f9; font-size: 13px; color: #334155; }
              .summary-table tr:last-child td { border-bottom: none; }
              .total-row { background: #f8fafc; font-weight: 800; color: #0f172a; }
              .quality-cell { font-weight: 700; color: #6366f1; }

              .detail-table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #e2e8f0; }
              .detail-table th { background: #f8fafc; color: #475569; padding: 12px 10px; text-align: left; font-size: 10px; text-transform: uppercase; border-bottom: 2px solid #e2e8f0; font-weight: 800; }
              .detail-table td { padding: 12px 10px; border-bottom: 1px solid #f1f5f9; font-size: 11px; color: #1e293b; }
              .detail-table tr:nth-child(even) { background-color: #fafbfc; }
              
              .badge-grade { display: inline-block; padding: 3px 8px; border-radius: 5px; font-weight: 800; font-size: 9px; letter-spacing: 0.3px; }
              .grade-a { background: #dcfce7; color: #166534; }
              .grade-b { background: #fef3c7; color: #92400e; }
              .grade-other { background: #f1f5f9; color: #475569; }

              .qty-cell { font-weight: 700; font-size: 13px; }
              .pi-cell { font-weight: 700; color: #0f172a; }

              .footer { margin-top: 50px; text-align: center; font-size: 10px; color: #94a3b8; border-top: 1px solid #f1f5f9; padding-top: 20px; }
            </style>
          </head>
          <body>
            <div class="header">
              <h1>Production Performance Report</h1>
              <p>${selectedDate.toLocaleDateString("en-GB", {
                day: "2-digit",
                month: "long",
                year: "numeric",
              })} | Shift: ${selectedShift} | Machine: ${selectedPress}</p>
            </div>

            <div class="section-title">Production Summary</div>
            <table class="summary-table">
              <thead>
                <tr>
                  <th>Machine Name</th>
                  <th>Quantity</th>
                  <th>B-Grade / Wastage</th>
                  <th>Total Output</th>
                  <th>Quality %</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Press-1</td>
                  <td>${summary.p1.good}</td>
                  <td>${summary.p1.bGrade}</td>
                  <td>${summary.p1.good + summary.p1.bGrade}</td>
                  <td class="quality-cell">${getQualityPercent(
                    summary.p1.good,
                    summary.p1.bGrade
                  )}</td>
                </tr>
                <tr>
                  <td>Press-2</td>
                  <td>${summary.p2.good}</td>
                  <td>${summary.p2.bGrade}</td>
                  <td>${summary.p2.good + summary.p2.bGrade}</td>
                  <td class="quality-cell">${getQualityPercent(
                    summary.p2.good,
                    summary.p2.bGrade
                  )}</td>
                </tr>
                <tr>
                  <td>Press-3</td>
                  <td>${summary.p3.good}</td>
                  <td>${summary.p3.bGrade}</td>
                  <td>${summary.p3.good + summary.p3.bGrade}</td>
                  <td class="quality-cell">${getQualityPercent(
                    summary.p3.good,
                    summary.p3.bGrade
                  )}</td>
                </tr>
                <tr>
                  <td>Press-4</td>
                  <td>${summary.p4.good}</td>
                  <td>${summary.p4.bGrade}</td>
                  <td>${summary.p4.good + summary.p4.bGrade}</td>
                  <td class="quality-cell">${getQualityPercent(
                    summary.p4.good,
                    summary.p4.bGrade
                  )}</td>
                </tr>
                <tr class="total-row">
                  <td>GRAND TOTAL</td>
                  <td>${summary.totalGood}</td>
                  <td>${summary.totalBGrade}</td>
                  <td>${summary.totalGood + summary.totalBGrade}</td>
                  <td class="quality-cell">${getQualityPercent(
                    summary.totalGood,
                    summary.totalBGrade
                  )}</td>
                </tr>
              </tbody>
            </table>

            <div class="section-title">Detailed Production Log</div>
            <table class="detail-table">
              <thead>
                <tr>
                  <th>Time / Shift</th>
                  <th>PI Number</th>
                  <th>Product Specification</th>
                  <th>Grade</th>
                  <th>Machine</th>
                  <th>Quantity</th>
                </tr>
              </thead>
              <tbody>
                ${[...logs]
                  .sort((a, b) => {
                    // Sort by machine (press_number) first
                    if (a.press_number !== b.press_number) {
                      return a.press_number - b.press_number;
                    }
                    // Then by time (created_at)
                    return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
                  })
                  .map((log) => {
                    const gradeClass =
                      log.grade === "A"
                        ? "grade-a"
                        : log.grade === "C"
                        ? "grade-b"
                        : "grade-other";
                    const gradeLabel =
                      log.grade === "C" ? "B-GRADE" : `${log.board_category} ${log.grade}`;
                    const timeStr = new Date(log.created_at).toLocaleTimeString(
                      [],
                      { hour: "2-digit", minute: "2-digit" }
                    );
                    // Paper codes: show as BSL if same, otherwise slash separated
                    const paperDisplay =
                      log.paper1_code === log.paper2_code
                        ? `${log.paper1_code} (BSL)`
                        : `${log.paper1_code} / ${log.paper2_code}`;
                    return `
                    <tr>
                      <td>${timeStr} (${log.shift})</td>
                      <td class="pi-cell">${log.pi_number}</td>
                      <td>${paperDisplay} • ${log.thickness}mm • ${log.finish}</td>
                      <td><span class="badge-grade ${gradeClass}">${gradeLabel}</span></td>
                      <td>Press-${log.press_number}</td>
                      <td class="qty-cell">${log.total}</td>
                    </tr>
                  `;
                  })
                  .join("")}
              </tbody>
            </table>

            <div class="footer">
              Generated by Production Control System • ${new Date().toLocaleString(
                "en-IN"
              )}
            </div>
          </body>
        </html>
      `;
      const { uri } = await Print.printToFileAsync({ html: htmlContent });
      await Sharing.shareAsync(uri);
    } catch (e) {
      Alert.alert("Error", "Could not generate PDF report.");
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <Stack.Screen options={{ title: "Production History" }} />

      <View style={styles.filterContainer}>
        <View style={styles.searchContainer}>
          <MaterialIcons
            name="search"
            size={22}
            color="#64748B"
            style={styles.searchIcon}
          />
          <TextInput
            style={styles.searchInput}
            placeholder="Search by PI Number..."
            value={piFilter}
            onChangeText={setPiFilter}
            autoCapitalize="characters"
          />
          {piFilter.length > 0 && (
            <TouchableOpacity onPress={() => setPiFilter("")}>
              <MaterialIcons name="close" size={20} color="#94A3B8" />
            </TouchableOpacity>
          )}
        </View>

        {piFilter.length === 0 && (
          <View style={styles.dateControl}>
            <TouchableOpacity
              onPress={() => changeDate(-1)}
              style={styles.dateBtn}
            >
              <MaterialIcons name="chevron-left" size={28} color="#0F172A" />
            </TouchableOpacity>
            <Text style={styles.dateText}>
              {selectedDate.toLocaleDateString("en-GB", {
                day: "2-digit",
                month: "short",
                year: "numeric",
              })}
            </Text>
            <TouchableOpacity
              onPress={() => changeDate(1)}
              style={styles.dateBtn}
            >
              <MaterialIcons name="chevron-right" size={28} color="#0F172A" />
            </TouchableOpacity>
          </View>
        )}

        <View style={styles.filtersRow}>
          <View style={[styles.segmentRow, { flex: 1, marginRight: 8 }]}>
            <Text style={styles.filterLabel}>Shift</Text>
            <View style={styles.segment}>
              {["All", "Day", "Night"].map((s) => (
                <TouchableOpacity
                  key={s}
                  style={[
                    styles.segmentBtn,
                    selectedShift === s && styles.segmentBtnActive,
                  ]}
                  onPress={() => setSelectedShift(s as any)}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      selectedShift === s && styles.segmentTextActive,
                    ]}
                  >
                    {s}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <View style={[styles.segmentRow, { flex: 1.4 }]}>
            <Text style={styles.filterLabel}>Machine</Text>
            <View style={styles.segment}>
              {["All", "1", "2", "3", "4"].map((p) => {
                const pVal = p === "All" ? "All" : `0${p}`;
                return (
                  <TouchableOpacity
                    key={p}
                    style={[
                      styles.segmentBtn,
                      selectedPress === pVal && styles.segmentBtnActive,
                    ]}
                    onPress={() => setSelectedPress(pVal as any)}
                  >
                    <Text
                      style={[
                        styles.segmentText,
                        selectedPress === pVal && styles.segmentTextActive,
                      ]}
                    >
                      {p}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>

        <TouchableOpacity style={styles.downloadBtn} onPress={generatePdf}>
          <MaterialIcons
            name="file-download"
            size={18}
            color="white"
            style={{ marginRight: 6 }}
          />
          <Text style={styles.downloadText}>Download PDF Report</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator color="#0F172A" />
        </View>
      ) : (
        <FlatList
          data={logs}
          renderItem={({ item }) => <LogEntry item={item} />}
          keyExtractor={(item) => item.id.toString()}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Ionicons
                name="document-text-outline"
                size={48}
                color="#E2E8F0"
              />
              <Text style={styles.emptyText}>
                No logs found for this filter.
              </Text>
            </View>
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F8FAFC" },
  centered: { flex: 1, justifyContent: "center", alignItems: "center" },
  filterContainer: {
    backgroundColor: "#fff",
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  searchContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F1F5F9",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 12,
  },
  searchIcon: { marginRight: 8 },
  searchInput: { flex: 1, fontSize: 15, color: "#1E293B", fontWeight: "500" },
  dateControl: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  dateBtn: { padding: 4 },
  dateText: {
    fontSize: 16,
    fontWeight: "700",
    color: "#0F172A",
    marginHorizontal: 12,
  },
  filtersRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  segmentRow: { flexDirection: "column" },
  filterLabel: {
    fontSize: 10,
    fontWeight: "700",
    color: "#64748B",
    marginBottom: 4,
    textTransform: "uppercase",
  },
  segment: {
    flexDirection: "row",
    backgroundColor: "#F1F5F9",
    borderRadius: 8,
    padding: 2,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 6,
    alignItems: "center",
    borderRadius: 6,
  },
  segmentBtnActive: { backgroundColor: "#0F172A" },
  segmentText: { fontSize: 12, color: "#64748B", fontWeight: "600" },
  segmentTextActive: { color: "#fff", fontWeight: "700" },
  downloadBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#6366f1",
    paddingVertical: 10,
    borderRadius: 8,
  },
  downloadText: { color: "#fff", fontWeight: "700", fontSize: 14 },
  list: { padding: 12 },
  entryRow: {
    backgroundColor: "#fff",
    padding: 12,
    borderRadius: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    flexDirection: "row",
  },
  leftColumn: { flex: 1, marginRight: 10 },
  rightColumn: { justifyContent: "center", alignItems: "center", minWidth: 70 },
  rowHeader: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 4,
  },
  designText: { fontSize: 14, fontWeight: "700", color: "#0F172A" },
  badge: {
    backgroundColor: "#EFF6FF",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  badgeText: { fontSize: 10, fontWeight: "700", color: "#2563EB" },
  paperRow: { marginBottom: 6 },
  paperText: { fontSize: 12, color: "#64748B" },
  rowFooter: {
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    paddingTop: 6,
    gap: 2,
  },
  piText: { fontSize: 12, color: "#475569" },
  metaText: { fontSize: 10, color: "#94A3B8" },
  qtyHighlight: {
    backgroundColor: "#0F172A",
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 10,
    alignItems: "center",
    minWidth: 60,
  },
  qtyHighlightLabel: {
    fontSize: 8,
    color: "#94A3B8",
    textTransform: "uppercase",
    fontWeight: "700",
    marginBottom: 2,
  },
  qtyHighlightValue: { fontSize: 20, fontWeight: "800", color: "#ffffff" },
  emptyState: { padding: 60, alignItems: "center", gap: 10 },
  emptyText: { fontSize: 14, color: "#94A3B8", fontWeight: "500" },
});
