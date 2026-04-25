import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { supabase } from "../lib/supabase";

type PlanRow = {
  id: number;
  pi_number: string;
  paper_code: string;
  sheets_requested: number;
  status: string;
  priority_index: number;
  board_specs: any;
  created_at: string;
};

type ProdRow = {
  id: string;
  pi_id: string;
  paper_id: string;
  machine_id: string;
  shift: string;
  production_date: string;
  sheets_cut: number | null;
  consumption: number | null;
  start_time: string | null;
  end_time: string | null;
  opening_weight: number | null;
  closing_weight: number | null;
  remarks: string | null;
};

interface PaperPlanningModalProps {
  visible: boolean;
  onClose: () => void;
  order: {
    pi_number: string;
    items: Array<{
      id: number;
      pi_number: string;
      party_name: string;
      board_category: string;
      thickness: string;
      size: string;
      finish: string;
      paper1_code: string;
      paper2_code: string;
      pending: number;
    }>;
  } | null;
}

export default function PaperPlanningModal({ visible, onClose, order }: PaperPlanningModalProps) {
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [planRows, setPlanRows] = useState<PlanRow[]>([]);
  const [ongoingRows, setOngoingRows] = useState<ProdRow[]>([]);
  const [doneRows, setDoneRows] = useState<ProdRow[]>([]);
  const [paperMap, setPaperMap] = useState<Record<string, { code: string; name: string }>>({});
  const [machineMap, setMachineMap] = useState<Record<string, string>>({});

  const loadData = useCallback(async () => {
    if (!order) return;
    setLoading(true);
    try {
      // 1) Find pi_id in pi_data_v2
      const { data: piRow } = await supabase
        .from("pi_data_v2")
        .select("id")
        .eq("pi_number", order.pi_number)
        .maybeSingle();
      const piId = piRow?.id;

      // 2) Fetch plan rows (by pi_number — this app's own table)
      const { data: planData } = await supabase
        .from("paper_production_plan")
        .select("*")
        .eq("pi_number", order.pi_number)
        .order("priority_index", { ascending: true });

      // 3) Fetch paper_production rows for this PI (if we found pi_id)
      let prodData: ProdRow[] = [];
      if (piId) {
        const { data } = await supabase
          .from("paper_production")
          .select("*")
          .eq("pi_id", piId)
          .order("start_time", { ascending: false });
        prodData = (data as ProdRow[]) || [];
      }

      setPlanRows((planData as PlanRow[]) || []);
      setOngoingRows(prodData.filter((r) => !r.end_time));
      setDoneRows(prodData.filter((r) => !!r.end_time));

      // 4) Resolve paper_id → paper_code/name
      const paperIds = Array.from(new Set(prodData.map((r) => r.paper_id).filter(Boolean)));
      if (paperIds.length > 0) {
        const { data: papers } = await supabase
          .from("papers")
          .select("id, paper_code, paper_name")
          .in("id", paperIds);
        const pm: Record<string, { code: string; name: string }> = {};
        papers?.forEach((p: any) => {
          pm[p.id] = { code: p.paper_code, name: p.paper_name || p.paper_code };
        });
        setPaperMap(pm);
      } else {
        setPaperMap({});
      }

      // 5) Resolve machine_id → label (best-effort; table may have `name` or not)
      const machineIds = Array.from(new Set(prodData.map((r) => r.machine_id).filter(Boolean)));
      if (machineIds.length > 0) {
        const { data: machines } = await supabase
          .from("machines")
          .select("id, name")
          .in("id", machineIds);
        const mm: Record<string, string> = {};
        machines?.forEach((m: any) => {
          mm[m.id] = m.name || m.id.slice(0, 8);
        });
        setMachineMap(mm);
      } else {
        setMachineMap({});
      }
    } catch (e) {
      console.error("Error loading paper planning data:", e);
    } finally {
      setLoading(false);
    }
  }, [order]);

  useEffect(() => {
    if (visible && order) loadData();
  }, [visible, order, loadData]);

  const handleSendToPlanning = async () => {
    if (!order) return;
    const pendingItems = order.items.filter((i) => i.pending > 0);
    if (pendingItems.length === 0) {
      Alert.alert("No Pending Items", "All items in this order are completed.");
      return;
    }
    setSending(true);
    try {
      const { data: maxData } = await supabase
        .from("paper_production_plan")
        .select("priority_index")
        .order("priority_index", { ascending: false })
        .limit(1);
      let maxPriority = maxData?.[0]?.priority_index || 0;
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
            sheets_requested: item.pending * p.mult,
            priority_index: maxPriority,
            status: "planned",
          });
        });
      });
      if (inserts.length === 0) {
        Alert.alert("Error", "No paper requirements found.");
        return;
      }
      const { error } = await supabase.from("paper_production_plan").insert(inserts);
      if (error) throw error;
      Alert.alert("Success", `Added ${inserts.length} paper requirements to planning queue!`);
      loadData();
    } catch (e) {
      console.error("Error sending to planning:", e);
      Alert.alert("Error", "Failed to send to paper planning.");
    } finally {
      setSending(false);
    }
  };

  const handleRemoveOrderFromPlanning = () => {
    if (!order) return;
    Alert.alert(
      "Remove Order from Planning",
      `Remove all ${planRows.length} planned paper entries for ${order.pi_number}?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove All",
          style: "destructive",
          onPress: async () => {
            const { error } = await supabase
              .from("paper_production_plan")
              .delete()
              .eq("pi_number", order.pi_number);
            if (error) {
              Alert.alert("Error", "Failed to remove from planning.");
              return;
            }
            loadData();
          },
        },
      ]
    );
  };

  const handleRemoveFromPlanning = (row: PlanRow) => {
    Alert.alert(
      "Remove from Planning",
      `Remove ${row.paper_code} (${row.sheets_requested} sheets) from planning queue?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: async () => {
            const { error } = await supabase
              .from("paper_production_plan")
              .delete()
              .eq("id", row.id);
            if (error) {
              Alert.alert("Error", "Failed to remove from planning.");
              return;
            }
            loadData();
          },
        },
      ]
    );
  };

  const totals = {
    requested: planRows.reduce((s, r) => s + (r.sheets_requested || 0), 0),
    cut: doneRows.reduce((s, r) => s + (r.sheets_cut || 0), 0),
    ongoing: ongoingRows.length,
  };

  // Per-paper cut totals for this PI (keyed by paper_code via paperMap reverse lookup)
  const cutByPaperCode: Record<string, number> = {};
  doneRows.forEach((r) => {
    const code = paperMap[r.paper_id]?.code;
    if (!code) return;
    cutByPaperCode[code] = (cutByPaperCode[code] || 0) + (r.sheets_cut || 0);
  });

  // Group plan rows by pi_item_id for item-wise view
  const itemwise: Record<
    string,
    {
      itemId: string;
      specs: any;
      papers: Array<{ paper_code: string; requested: number }>;
    }
  > = {};
  planRows.forEach((r) => {
    const itemId = String(r.board_specs?.pi_item_id || "unknown");
    if (!itemwise[itemId]) {
      itemwise[itemId] = { itemId, specs: r.board_specs || {}, papers: [] };
    }
    const existing = itemwise[itemId].papers.find((p) => p.paper_code === r.paper_code);
    if (existing) existing.requested += r.sheets_requested || 0;
    else itemwise[itemId].papers.push({ paper_code: r.paper_code, requested: r.sheets_requested || 0 });
  });

  const fmtDuration = (start: string | null, end: string | null) => {
    if (!start) return "";
    const s = new Date(start).getTime();
    const e = end ? new Date(end).getTime() : Date.now();
    const mins = Math.round((e - s) / 60000);
    if (mins < 60) return `${mins}m`;
    return `${Math.floor(mins / 60)}h ${mins % 60}m`;
  };

  const fmtTime = (t: string | null) =>
    t
      ? new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : "";

  const fmtDate = (t: string | null) =>
    t
      ? new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short" })
      : "";

  const hasAnyPlanned = planRows.length > 0;

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />
        <View style={styles.box}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Paper Planning</Text>
              <Text style={styles.subtitle}>{order?.pi_number}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color="#64748B" />
            </TouchableOpacity>
          </View>

          {/* Summary strip */}
          <View style={styles.summary}>
            <View style={styles.summaryCell}>
              <Text style={styles.summaryLabel}>Requested</Text>
              <Text style={styles.summaryValue}>{totals.requested}</Text>
            </View>
            <View style={styles.summaryCell}>
              <Text style={styles.summaryLabel}>Cut</Text>
              <Text style={[styles.summaryValue, { color: "#10B981" }]}>{totals.cut}</Text>
            </View>
            <View style={styles.summaryCell}>
              <Text style={styles.summaryLabel}>Ongoing</Text>
              <Text style={[styles.summaryValue, { color: "#F59E0B" }]}>{totals.ongoing}</Text>
            </View>
          </View>

          {loading ? (
            <View style={styles.loading}>
              <ActivityIndicator size="large" color="#3B82F6" />
            </View>
          ) : (
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 8 }}>
              {/* Item-wise breakdown */}
              {Object.keys(itemwise).length > 0 && (
                <View style={styles.section}>
                  <Text style={[styles.sectionTitle, { color: "#0F172A" }]}>
                    Item-wise Paper Production
                  </Text>
                  {Object.values(itemwise).map((it) => (
                    <View key={it.itemId} style={styles.itemBlock}>
                      <Text style={styles.itemHeader}>
                        {[
                          it.specs.board_category,
                          it.specs.thickness && `${it.specs.thickness}mm`,
                          it.specs.size,
                          it.specs.finish,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </Text>
                      {it.papers.map((p) => {
                        const cut = cutByPaperCode[p.paper_code] || 0;
                        const isDone = cut >= p.requested && p.requested > 0;
                        return (
                          <View key={p.paper_code} style={styles.itemPaperRow}>
                            <Text style={styles.itemPaperCode}>{p.paper_code}</Text>
                            <View style={styles.itemPaperProgress}>
                              <Text
                                style={[
                                  styles.itemPaperProgressText,
                                  isDone && { color: "#10B981" },
                                ]}
                              >
                                {cut} / {p.requested}
                              </Text>
                              {isDone && (
                                <Ionicons name="checkmark-circle" size={12} color="#10B981" />
                              )}
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  ))}
                  <Text style={styles.itemwiseNote}>
                    Note: Cut totals are aggregated per paper across this PI.
                  </Text>
                </View>
              )}

              {/* Ongoing */}
              {ongoingRows.length > 0 && (
                <View style={styles.section}>
                  <Text style={[styles.sectionTitle, { color: "#F59E0B" }]}>
                    ● Ongoing ({ongoingRows.length})
                  </Text>
                  {ongoingRows.map((r) => {
                    const p = paperMap[r.paper_id];
                    return (
                      <View key={r.id} style={[styles.row, { borderLeftColor: "#F59E0B" }]}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.rowPaper}>
                            {p ? p.code : r.paper_id.slice(0, 8)}
                            {p?.name && p.name !== p.code ? ` · ${p.name}` : ""}
                          </Text>
                          <Text style={styles.rowMeta}>
                            {machineMap[r.machine_id] || "Machine"} · {r.shift} · Started {fmtTime(r.start_time)} ({fmtDuration(r.start_time, null)})
                          </Text>
                          {r.opening_weight != null && (
                            <Text style={styles.rowMeta}>Opening: {r.opening_weight} kg</Text>
                          )}
                        </View>
                        <View style={styles.runningDot} />
                      </View>
                    );
                  })}
                </View>
              )}

              {/* Done */}
              {doneRows.length > 0 && (
                <View style={styles.section}>
                  <Text style={[styles.sectionTitle, { color: "#10B981" }]}>
                    ✓ Done ({doneRows.length})
                  </Text>
                  {doneRows.map((r) => {
                    const p = paperMap[r.paper_id];
                    return (
                      <View key={r.id} style={[styles.row, { borderLeftColor: "#10B981" }]}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.rowPaper}>
                            {p ? p.code : r.paper_id.slice(0, 8)}
                            {p?.name && p.name !== p.code ? ` · ${p.name}` : ""}
                          </Text>
                          <Text style={styles.rowMeta}>
                            {machineMap[r.machine_id] || "Machine"} · {r.shift} · {fmtDate(r.production_date)} · {fmtDuration(r.start_time, r.end_time)}
                          </Text>
                          {r.consumption != null && (
                            <Text style={styles.rowMeta}>Consumed: {r.consumption} kg</Text>
                          )}
                        </View>
                        <View style={styles.qtyBadge}>
                          <Text style={styles.qtyLabel}>SHEETS</Text>
                          <Text style={styles.qtyValue}>{r.sheets_cut ?? 0}</Text>
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}

              {/* Planned / Pending */}
              {planRows.length > 0 && (
                <View style={styles.section}>
                  <Text style={[styles.sectionTitle, { color: "#3B82F6" }]}>
                    ○ Planned ({planRows.length})
                  </Text>
                  {planRows.map((r) => {
                    const specs = r.board_specs || {};
                    return (
                      <TouchableOpacity
                        key={r.id}
                        style={[styles.row, { borderLeftColor: "#3B82F6" }]}
                        onLongPress={() => handleRemoveFromPlanning(r)}
                        activeOpacity={0.7}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={styles.rowPaper}>{r.paper_code}</Text>
                          <Text style={styles.rowMeta}>
                            {[specs.board_category, specs.thickness && `${specs.thickness}mm`, specs.size, specs.finish]
                              .filter(Boolean)
                              .join(" · ")}
                          </Text>
                          <Text style={styles.rowMetaFaint}>
                            Priority #{r.priority_index} · {r.status} · long-press to remove
                          </Text>
                        </View>
                        <View style={styles.qtyBadge}>
                          <Text style={styles.qtyLabel}>SHEETS</Text>
                          <Text style={styles.qtyValue}>{r.sheets_requested}</Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {/* Empty state */}
              {ongoingRows.length === 0 && doneRows.length === 0 && planRows.length === 0 && (
                <View style={styles.empty}>
                  <Ionicons name="document-text-outline" size={36} color="#CBD5E1" />
                  <Text style={styles.emptyText}>Nothing in the paper pipeline yet</Text>
                </View>
              )}
            </ScrollView>
          )}

          {/* Action button: Send or Remove */}
          {hasAnyPlanned ? (
            <TouchableOpacity
              style={[styles.sendBtn, styles.sendBtnDanger]}
              onPress={handleRemoveOrderFromPlanning}
              disabled={sending}
            >
              <Ionicons name="trash" size={18} color="#fff" />
              <Text style={styles.sendBtnText}>Remove Order from Planning</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={styles.sendBtn}
              onPress={handleSendToPlanning}
              disabled={sending}
            >
              {sending ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Ionicons name="add-circle" size={18} color="#fff" />
                  <Text style={styles.sendBtnText}>Send Pending Items to Planning</Text>
                </>
              )}
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "center", alignItems: "center" },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.5)" },
  box: {
    width: "90%",
    maxWidth: 600,
    maxHeight: "85%",
    backgroundColor: "#fff",
    borderRadius: 16,
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  title: { fontSize: 15, fontWeight: "800", color: "#0F172A" },
  subtitle: { fontSize: 12, fontWeight: "600", color: "#64748B", marginTop: 2 },
  closeBtn: { padding: 4 },
  summary: {
    flexDirection: "row",
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: "#F8FAFC",
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  summaryCell: { flex: 1, alignItems: "center" },
  summaryLabel: { fontSize: 9, fontWeight: "700", color: "#94A3B8", textTransform: "uppercase" },
  summaryValue: { fontSize: 18, fontWeight: "900", color: "#0F172A", marginTop: 2 },
  loading: { padding: 40, alignItems: "center" },
  section: { paddingHorizontal: 12, paddingTop: 10 },
  sectionTitle: { fontSize: 11, fontWeight: "800", marginBottom: 6, letterSpacing: 0.5 },
  itemBlock: {
    backgroundColor: "#F8FAFC",
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  itemHeader: { fontSize: 12, fontWeight: "800", color: "#0F172A", marginBottom: 6 },
  itemPaperRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#E2E8F0",
  },
  itemPaperCode: { fontSize: 11, fontWeight: "700", color: "#1E293B" },
  itemPaperProgress: { flexDirection: "row", alignItems: "center", gap: 4 },
  itemPaperProgressText: { fontSize: 11, fontWeight: "800", color: "#64748B" },
  itemwiseNote: { fontSize: 9, fontStyle: "italic", color: "#94A3B8", marginTop: 2, marginBottom: 4 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#F8FAFC",
    borderLeftWidth: 3,
    borderRadius: 8,
    padding: 10,
    marginBottom: 6,
  },
  rowPaper: { fontSize: 13, fontWeight: "800", color: "#0F172A" },
  rowMeta: { fontSize: 10, fontWeight: "600", color: "#64748B", marginTop: 2 },
  rowMetaFaint: { fontSize: 9, fontWeight: "500", color: "#94A3B8", marginTop: 2 },
  runningDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: "#F59E0B" },
  qtyBadge: {
    backgroundColor: "#0F172A",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    alignItems: "center",
    minWidth: 60,
  },
  qtyLabel: { fontSize: 7, fontWeight: "800", color: "#94A3B8", letterSpacing: 0.5 },
  qtyValue: { fontSize: 16, fontWeight: "900", color: "#fff" },
  empty: { padding: 40, alignItems: "center" },
  emptyText: { fontSize: 12, fontWeight: "600", color: "#94A3B8", marginTop: 8 },
  sendBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#3B82F6",
    paddingVertical: 14,
    margin: 12,
    borderRadius: 10,
  },
  sendBtnDanger: { backgroundColor: "#EF4444" },
  sendBtnText: { color: "#fff", fontSize: 13, fontWeight: "800" },
});
