import { Ionicons } from "@expo/vector-icons";
import React, { useCallback } from "react";
import { Image, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

export const PRESS_COLORS: Record<number, { bg: string; text: string; light: string; border: string }> = {
  1: { bg: "#3B82F6", text: "#fff", light: "#EFF6FF", border: "#BFDBFE" },
  2: { bg: "#10B981", text: "#fff", light: "#ECFDF5", border: "#A7F3D0" },
  3: { bg: "#F97316", text: "#fff", light: "#FFF7ED", border: "#FED7AA" },
  4: { bg: "#8B5CF6", text: "#fff", light: "#F5F3FF", border: "#DDD6FE" },
  0: { bg: "#8B5CF6", text: "#fff", light: "#F3E8FF", border: "#D8B4FE" },
};

export const PLACEHOLDER_IMG = "https://placehold.co/100x100/eee/ccc?text=Paper";

export type ProductionEntry = {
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
  pi_number?: string;
  pi_item_id?: number;
};

export type ProductionItem = {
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
  paper1_url: string;
  paper2_code: string;
  paper2_name: string;
  paper2_url: string;
  quantity: number;
  produced: number;
  pending: number;
  paper1_allocated_stock: number;
  paper1_free_stock: number;
  paper2_allocated_stock: number;
  paper2_free_stock: number;
  board_free_stock: number;
  board_allocated_stock: number;
  remarks?: string;
  remark_audio_url?: string | null;
  is_revised?: boolean;
};

export type ItemWithLogs = ProductionItem & { itemLogs: ProductionEntry[] };

interface OrderItemRowProps {
  item: ItemWithLogs;
  index: number;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onItemPress?: (item: ProductionItem) => void;
  onEditItemLog?: (item: ProductionItem, log: ProductionEntry) => void;
  onAddFromStock?: (item: ProductionItem) => void;
  onEditRemark?: (item: ProductionItem) => void;
  readOnly?: boolean;
}

export const OrderItemRow = React.memo(function OrderItemRow({
  item,
  index,
  isExpanded,
  onToggleExpand,
  onItemPress,
  onEditItemLog,
  onAddFromStock,
  onEditRemark,
  readOnly = false,
}: OrderItemRowProps) {
  const handleEditLog = useCallback(
    (log: ProductionEntry) => {
      if (onEditItemLog) onEditItemLog(item, log);
    },
    [item, onEditItemLog]
  );

  const isBSL = item.paper1_code === item.paper2_code;
  const isCompleted = item.produced >= item.quantity;
  const isPartial = item.produced > 0 && item.produced < item.quantity;
  const remaining = Math.max(0, item.quantity - item.produced);
  const progressPct = Math.min((item.produced / item.quantity) * 100, 100);

  const hlCat = item.board_category !== "BAGASSE";
  const hlGrade = item.grade !== "A";
  const hlFinish = item.finish !== "H/G";
  const hlSize = item.size !== "8X4";
  const hlThick = parseFloat(item.thickness) !== 17;

  const ringSize = 40;
  const sw = 2.5;
  const r = (ringSize - sw) / 2;
  const circ = 2 * Math.PI * r;
  const dashOff = circ - (progressPct / 100) * circ;
  const ringColor = isCompleted ? "#10B981" : isPartial ? "#F59E0B" : "#E2E8F0";

  return (
    <View style={[T.rowWrap, isCompleted && T.rowCompleted, item.is_revised && T.rowRevised]}>
      <TouchableOpacity style={T.dataRow} onPress={onToggleExpand} activeOpacity={0.7}>
        <Text style={[T.cell, T.colHash, T.cellNum]}>{index}</Text>
        <Text style={[T.cell, T.colCategory, T.cellCategory, hlCat && T.hl]} numberOfLines={2}>
          {item.board_category}
        </Text>
        <Text style={[T.cell, T.colSize, hlSize && T.hl]}>{item.size}</Text>
        <Text style={[T.cell, T.colThick, hlThick && T.hl]}>{item.thickness}mm</Text>
        <Text style={[T.cell, T.colFinish, T.cellBold, hlFinish && T.hl]}>{item.finish}</Text>
        <Text style={[T.cell, T.colGrade, T.cellBold, hlGrade && T.hl]}>{item.grade} Grade</Text>

        {/* Papers */}
        <View style={[T.colPapers, T.cellPapers]}>
          <View style={T.paperImgWrap}>
            <Image source={{ uri: item.paper1_url || PLACEHOLDER_IMG }} style={T.paperImg} resizeMode="cover" />
            <Text style={[T.imgKg, item.paper1_free_stock === 0 && T.imgKgZero]}>{item.paper1_free_stock} kg</Text>
          </View>
          <View style={T.paperImgWrap}>
            <Image source={{ uri: item.paper2_url || PLACEHOLDER_IMG }} style={T.paperImg} resizeMode="cover" />
            <Text style={[T.imgKg, !isBSL && item.paper2_free_stock === 0 && T.imgKgZero]}>
              {isBSL ? "" : `${item.paper2_free_stock} kg`}
            </Text>
          </View>
          <View style={T.paperTextCol}>
            <View style={T.paperCodeRow}>
              <Text style={T.paperCode} numberOfLines={1}>
                {isBSL ? item.paper1_code : `${item.paper1_code} / ${item.paper2_code}`}
              </Text>
              {isBSL && (
                <View style={T.bslBadge}>
                  <Text style={T.bslBadgeText}>BSL</Text>
                </View>
              )}
              {item.is_revised && (
                <View style={T.revBadge}>
                  <Text style={T.revBadgeText}>REVISED</Text>
                </View>
              )}
            </View>
            <Text style={T.paperName} numberOfLines={2}>
              {isBSL ? item.paper1_name : `${item.paper1_name} / ${item.paper2_name}`}
            </Text>
          </View>
        </View>

        {/* Stock cards */}
        <View style={T.stkCol}>
          {item.board_free_stock + item.board_allocated_stock > 0 ? (
            <View style={T.stkCardTotal}>
              <Text style={T.stkCardLbl}>TOTAL</Text>
              <Text style={T.stkCardTotalNum}>{item.board_free_stock + item.board_allocated_stock}</Text>
            </View>
          ) : (
            <View style={T.stkCardEmpty} />
          )}
          {item.board_free_stock > 0 ? (
            <TouchableOpacity
              style={T.stkCardFree}
              onPress={() => !readOnly && onAddFromStock && onAddFromStock(item)}
              activeOpacity={readOnly ? 1 : 0.7}
            >
              <Text style={T.stkCardLbl}>FREE</Text>
              <Text style={T.stkCardFreeNum}>{item.board_free_stock}</Text>
            </TouchableOpacity>
          ) : (
            <View style={T.stkCardEmpty} />
          )}
        </View>

        {/* Remark */}
        <TouchableOpacity
          style={T.remarkCol}
          onPress={() => !readOnly && onEditRemark && onEditRemark(item)}
          activeOpacity={readOnly ? 1 : 0.6}
        >
          {item.remarks || item.remark_audio_url ? (
            <View style={T.remarkFilled}>
              {item.remark_audio_url && <Ionicons name="volume-medium" size={16} color="#3B82F6" />}
              {item.remarks && (
                <Text style={T.remarkColText} numberOfLines={2}>
                  {item.remarks}
                </Text>
              )}
            </View>
          ) : (
            <View style={T.remarkEmpty}>
              <Ionicons name="chatbox-ellipses" size={18} color="#64748B" />
            </View>
          )}
        </TouchableOpacity>

        {/* Qty ring */}
        <TouchableOpacity
          style={T.qtyWrap}
          onPress={() => !readOnly && onItemPress && onItemPress(item)}
          activeOpacity={readOnly ? 1 : 0.5}
        >
          <View style={T.qtyRing}>
            <Svg width={ringSize} height={ringSize} style={T.qtySvg}>
              <Circle cx={ringSize / 2} cy={ringSize / 2} r={r} stroke="#E5E7EB" strokeWidth={sw} fill="none" />
              {progressPct > 0 && (
                <Circle
                  cx={ringSize / 2}
                  cy={ringSize / 2}
                  r={r}
                  stroke={ringColor}
                  strokeWidth={sw}
                  fill="none"
                  strokeDasharray={`${circ}`}
                  strokeDashoffset={dashOff}
                  strokeLinecap="round"
                  rotation="-90"
                  origin={`${ringSize / 2}, ${ringSize / 2}`}
                />
              )}
            </Svg>
            <Text
              style={[T.qtyNum, isCompleted && T.qtyDone, isPartial && T.qtyWarn]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {item.quantity}
            </Text>
          </View>
          {isCompleted ? (
            <Ionicons name="checkmark-circle" size={10} color="#10B981" />
          ) : remaining > 0 && remaining !== item.quantity ? (
            <Text style={T.qtyLeft}>{remaining} left</Text>
          ) : null}
        </TouchableOpacity>
      </TouchableOpacity>

      {/* Expandable */}
      {isExpanded && (
        <View style={T.expandRow}>
          {!readOnly && (
            <TouchableOpacity style={T.logBtn} onPress={() => onItemPress && onItemPress(item)}>
              <Ionicons name="add-circle" size={13} color="#fff" />
              <Text style={T.logBtnText}>Log Production</Text>
            </TouchableOpacity>
          )}
          {item.itemLogs.map((log) => {
            const isFromStock = log.source === "FROM_STOCK";
            const isBGrade = log.grade === "C";
            const pc = PRESS_COLORS[isFromStock ? 0 : log.press_number] || PRESS_COLORS[1];
            return (
              <TouchableOpacity
                key={log.id}
                style={[T.logPill, { backgroundColor: pc.light, borderColor: pc.border }, isBGrade && T.logPillB]}
                onPress={() => !readOnly && handleEditLog(log)}
                activeOpacity={readOnly ? 1 : 0.7}
              >
                <View style={[T.logDot, { backgroundColor: isBGrade ? "#F59E0B" : pc.bg }]} />
                <Text style={[T.logPillLabel, { color: isBGrade ? "#92400E" : pc.bg }]}>
                  {isFromStock ? "STK" : `P${log.press_number}`}
                </Text>
                <Text style={T.logPillQty}>{log.total}</Text>
                <Text style={T.logPillMeta}>
                  {new Date(log.production_date).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })} · {log.shift}
                </Text>
              </TouchableOpacity>
            );
          })}
          {item.itemLogs.length === 0 && readOnly && (
            <Text style={T.noLogsText}>No production logged yet</Text>
          )}
        </View>
      )}
    </View>
  );
});

export const T = StyleSheet.create({
  colHash: { width: 22 },
  colCategory: { width: 56 },
  colSize: { width: 32 },
  colThick: { width: 36 },
  colFinish: { width: 30 },
  colGrade: { width: 56 },
  colPapers: { flex: 1, maxWidth: 350 },
  colQty: { width: 54 },
  tableHeader: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    paddingHorizontal: 6,
    paddingVertical: 3,
    backgroundColor: "#F1F5F9",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#CBD5E1",
  },
  thText: {
    fontSize: 8,
    fontWeight: "700" as const,
    color: "#94A3B8",
    textTransform: "uppercase" as const,
    textAlign: "center" as const,
    letterSpacing: 0.3,
  },
  rowWrap: {
    backgroundColor: "#fff",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#E2E8F0",
  },
  rowCompleted: { borderLeftWidth: 5, borderLeftColor: "#10B981" },
  rowRevised: { borderLeftWidth: 3, borderLeftColor: "#EF4444" },
  dataRow: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    minHeight: 52,
    paddingVertical: 5,
    paddingHorizontal: 6,
  },
  cell: { fontSize: 10, color: "#1E293B", textAlign: "center" as const },
  cellBold: { fontWeight: "800" as const },
  cellNum: { fontSize: 10, fontWeight: "600" as const, color: "#94A3B8" },
  cellCategory: { fontWeight: "800" as const, fontSize: 9, textTransform: "uppercase" as const },
  hl: { color: "#DC2626", fontWeight: "900" as const },
  cellPapers: { flexDirection: "row" as const, alignItems: "center" as const, paddingHorizontal: 4, gap: 4 },
  paperImgWrap: { alignItems: "center" as const },
  paperImg: {
    width: 30, height: 38, borderRadius: 3,
    backgroundColor: "#F1F5F9",
    borderWidth: StyleSheet.hairlineWidth, borderColor: "#CBD5E1",
  },
  imgKg: { fontSize: 6, fontWeight: "700" as const, color: "#94A3B8", marginTop: 1 },
  imgKgZero: { color: "#EF4444" },
  paperTextCol: { flex: 1 },
  paperCodeRow: { flexDirection: "row" as const, alignItems: "center" as const, gap: 4 },
  paperCode: { fontSize: 10, fontWeight: "800" as const, color: "#0F172A" },
  paperName: { fontSize: 7, fontWeight: "500" as const, color: "#64748B", marginTop: 1, textTransform: "uppercase" as const },
  bslBadge: { backgroundColor: "#DBEAFE", borderRadius: 3, paddingHorizontal: 4, paddingVertical: 1 },
  bslBadgeText: { fontSize: 7, fontWeight: "900" as const, color: "#2563EB" },
  revBadge: { backgroundColor: "#FEE2E2", borderRadius: 3, paddingHorizontal: 4, paddingVertical: 1 },
  revBadgeText: { fontSize: 7, fontWeight: "900" as const, color: "#DC2626" },
  stkCol: { flexDirection: "row" as const, alignItems: "center" as const, gap: 4, marginHorizontal: 6 },
  stkCardTotal: {
    width: 36, alignSelf: "stretch" as const,
    backgroundColor: "#F1F5F9", borderWidth: 1, borderColor: "#CBD5E1", borderRadius: 6,
    alignItems: "center" as const, justifyContent: "center" as const, paddingVertical: 4,
  },
  stkCardFree: {
    width: 36, alignSelf: "stretch" as const,
    backgroundColor: "#ECFDF5", borderWidth: 1.5, borderColor: "#10B981", borderRadius: 6,
    alignItems: "center" as const, justifyContent: "center" as const, paddingVertical: 4,
  },
  stkCardEmpty: { width: 36 },
  stkCardLbl: { fontSize: 6, fontWeight: "800" as const, color: "#64748B", letterSpacing: 0.3 },
  stkCardTotalNum: { fontSize: 12, fontWeight: "900" as const, color: "#334155", marginTop: 1 },
  stkCardFreeNum: { fontSize: 12, fontWeight: "900" as const, color: "#059669", marginTop: 1 },
  remarkCol: {
    width: 80, alignItems: "center" as const, justifyContent: "center" as const,
    paddingHorizontal: 4, paddingVertical: 4,
  },
  remarkEmpty: {
    width: 34, height: 34, borderRadius: 8,
    backgroundColor: "#F1F5F9", borderWidth: 1, borderColor: "#CBD5E1",
    alignItems: "center" as const, justifyContent: "center" as const,
  },
  remarkFilled: {
    alignItems: "center" as const, justifyContent: "center" as const,
    flexDirection: "row" as const, gap: 4,
    backgroundColor: "#FEF2F2", borderWidth: 1, borderColor: "#FCA5A5",
    borderRadius: 8, paddingHorizontal: 6, paddingVertical: 4,
    minWidth: 34, minHeight: 34,
  },
  remarkColText: {
    fontSize: 9, fontWeight: "700" as const, color: "#DC2626", fontStyle: "italic" as const,
    textAlign: "center" as const, flexShrink: 1,
  },
  qtyWrap: {
    alignItems: "center" as const, justifyContent: "center" as const,
    paddingRight: 10, marginLeft: "auto" as const,
  },
  qtyRing: { width: 40, height: 40, alignItems: "center" as const, justifyContent: "center" as const },
  qtySvg: { position: "absolute" as const },
  qtyNum: { fontSize: 13, fontWeight: "900" as const, color: "#0F172A", textAlign: "center" as const },
  qtyDone: { color: "#10B981" },
  qtyWarn: { color: "#92400E" },
  qtyLeft: { fontSize: 9, fontWeight: "900" as const, color: "#F59E0B", marginTop: 1 },
  expandRow: {
    flexDirection: "row" as const, flexWrap: "wrap" as const, alignItems: "center" as const,
    gap: 5, paddingHorizontal: 10, paddingVertical: 6,
    backgroundColor: "#F8FAFC", borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "#E2E8F0",
  },
  logBtn: {
    flexDirection: "row" as const, alignItems: "center" as const, gap: 3,
    backgroundColor: "#3B82F6", paddingHorizontal: 8, paddingVertical: 4, borderRadius: 5,
  },
  logBtnText: { fontSize: 9, fontWeight: "700" as const, color: "#fff" },
  logPill: {
    flexDirection: "row" as const, alignItems: "center" as const, gap: 3,
    paddingHorizontal: 5, paddingVertical: 2, borderRadius: 4, borderWidth: 1,
  },
  logPillB: { backgroundColor: "#FEF3C7", borderColor: "#FDE68A" },
  logDot: { width: 5, height: 5, borderRadius: 3 },
  logPillLabel: { fontSize: 8, fontWeight: "800" as const },
  logPillQty: { fontSize: 10, fontWeight: "900" as const, color: "#1E293B" },
  logPillMeta: { fontSize: 7, fontWeight: "600" as const, color: "#94A3B8" },
  noLogsText: { fontSize: 10, color: "#94A3B8", fontStyle: "italic" as const, padding: 8 },
  remarkRow: { flexDirection: "row" as const, alignItems: "center" as const, gap: 4, paddingTop: 4 },
  remarksText: { fontSize: 9, fontWeight: "500" as const, color: "#64748B", fontStyle: "italic" as const, flex: 1 },
  remarkInline: { fontSize: 7, fontWeight: "700" as const, color: "#DC2626", fontStyle: "italic" as const, marginTop: 1 },
});
