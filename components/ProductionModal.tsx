import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Haptics from "expo-haptics";
import React, { useEffect, useState, memo } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

// Press color system — must match the one in index.tsx
const PRESS_COLORS: Record<number, { bg: string; text: string; light: string; border: string }> = {
  1: { bg: "#3B82F6", text: "#fff", light: "#EFF6FF", border: "#BFDBFE" },
  2: { bg: "#10B981", text: "#fff", light: "#ECFDF5", border: "#A7F3D0" },
  3: { bg: "#F97316", text: "#fff", light: "#FFF7ED", border: "#FED7AA" },
  4: { bg: "#8B5CF6", text: "#fff", light: "#F5F3FF", border: "#DDD6FE" },
};

interface ProductionModalProps {
  visible: boolean;
  onClose: () => void;
  onSave: (data: {
    pressNo: number;
    prodQty: string;
    bGradeQty: string;
  }) => void;
  onSaveFromStock?: (data: { qty: string }) => void;
  onDelete?: () => void;
  selectedItem: {
    grade: string;
    paper1_code: string;
    paper2_code: string;
    board_category: string;
    thickness: string;
    size: string;
    finish: string;
    board_free_stock?: number;
  } | null;
  isSubmitting: boolean;
  initialData?: {
    id: number;
    pressNo: number;
    qty: string;
    isBGrade: boolean;
  } | null;
  isFromStock?: boolean;
}

function ProductionModal({
  visible,
  onClose,
  onSave,
  onSaveFromStock,
  onDelete,
  selectedItem,
  isSubmitting,
  initialData,
  isFromStock = false,
}: ProductionModalProps) {
  const [pressNo, setPressNo] = useState<number | null>(null);
  const [prodQty, setProdQty] = useState("");
  const [bGradeQty, setBGradeQty] = useState("");
  const [stockQty, setStockQty] = useState("");

  const isEditMode = !!initialData;

  useEffect(() => {
    if (visible) {
      if (isFromStock) {
        setStockQty("");
        setPressNo(null);
        setProdQty("");
        setBGradeQty("");
      } else if (initialData) {
        setPressNo(initialData.pressNo);
        if (initialData.isBGrade) {
          setProdQty("");
          setBGradeQty(initialData.qty);
        } else {
          setProdQty(initialData.qty);
          setBGradeQty("");
        }
        setStockQty("");
      } else {
        // Smart default: load last used press from memory
        AsyncStorage.getItem("@last_press").then((val) => {
          if (val) setPressNo(parseInt(val));
          else setPressNo(null);
        });
        setProdQty("");
        setBGradeQty("");
        setStockQty("");
      }
    }
  }, [visible, initialData, isFromStock]);

  const handlePressSelect = (num: number) => {
    setPressNo(num);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const handlePressSave = () => {
    if (isFromStock) {
      const qty = parseInt(stockQty) || 0;
      if (qty <= 0) {
        Alert.alert("Input Required", "Please enter a valid quantity.");
        return;
      }
      if (selectedItem?.board_free_stock && qty > selectedItem.board_free_stock) {
        Alert.alert("Insufficient Stock", `Only ${selectedItem.board_free_stock} available.`);
        return;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onSaveFromStock?.({ qty: stockQty });
      return;
    }

    if (!pressNo) {
      Alert.alert("Machine Required", "Please select a press machine.");
      return;
    }

    const pQty = prodQty || "0";
    const bQty = bGradeQty || "0";

    if (parseInt(pQty) === 0 && parseInt(bQty) === 0) {
      Alert.alert("Input Required", "Please enter at least one quantity.");
      return;
    }

    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onSave({ pressNo, prodQty: pQty, bGradeQty: bQty });
  };

  const isFormValid = isFromStock
    ? stockQty.length > 0 && parseInt(stockQty) > 0
    : pressNo !== null && (prodQty.length > 0 || bGradeQty.length > 0);

  const activePressColor = pressNo ? PRESS_COLORS[pressNo] : null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      {/* Backdrop */}
      <TouchableOpacity
        style={styles.backdrop}
        activeOpacity={1}
        onPress={onClose}
      />

      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.sheetWrapper}
        pointerEvents="box-none"
      >
        <View style={styles.sheet}>
          {/* Drag Handle */}
          <View style={styles.dragHandleRow}>
            <View style={styles.dragHandle} />
          </View>

          {/* Item Info Header — compact single line */}
          <View style={[styles.itemHeader, isFromStock && styles.itemHeaderStock]}>
            <View style={styles.itemHeaderLeft}>
              <Text style={styles.itemHeaderTitle} numberOfLines={1}>
                {isFromStock
                  ? "Add from Stock"
                  : selectedItem?.paper1_code === selectedItem?.paper2_code
                  ? `${selectedItem?.paper1_code} (BSL)`
                  : `${selectedItem?.paper1_code} / ${selectedItem?.paper2_code}`}
              </Text>
              <Text style={styles.itemHeaderSub} numberOfLines={1}>
                {selectedItem?.board_category} {selectedItem?.thickness}mm · {selectedItem?.size} · {selectedItem?.finish}
              </Text>
            </View>
            <View style={[styles.gradeBadge, isFromStock && styles.gradeBadgeStock]}>
              <Text style={styles.gradeBadgeText}>
                {isFromStock ? "STK" : initialData?.isBGrade ? "C" : selectedItem?.grade || "A"}
              </Text>
            </View>
          </View>

          {isFromStock ? (
            /* ── Stock Mode ── */
            <View style={styles.stockContent}>
              <View style={styles.stockAvailable}>
                <Text style={styles.stockAvailLabel}>AVAILABLE</Text>
                <Text style={styles.stockAvailValue}>{selectedItem?.board_free_stock || 0}</Text>
              </View>
              <View style={styles.stockInputWrap}>
                <Text style={styles.inputLabel}>QUANTITY TO ADD</Text>
                <TextInput
                  style={styles.bigInput}
                  keyboardType="number-pad"
                  placeholder="0"
                  placeholderTextColor="#CBD5E1"
                  value={stockQty}
                  onChangeText={setStockQty}
                  editable={!isSubmitting}
                  selectTextOnFocus
                  returnKeyType="done"
                  autoFocus
                />
              </View>
            </View>
          ) : (
            /* ── Production Mode ── */
            <View style={styles.productionContent}>
              {/* Press Selection — horizontal row */}
              <Text style={styles.inputLabel}>SELECT PRESS</Text>
              <View style={styles.pressRow}>
                {[1, 2, 3, 4].map((num) => {
                  const pc = PRESS_COLORS[num];
                  const isActive = pressNo === num;
                  return (
                    <TouchableOpacity
                      key={num}
                      style={[
                        styles.pressChip,
                        { borderColor: pc.border },
                        isActive && { backgroundColor: pc.bg, borderColor: pc.bg },
                      ]}
                      onPress={() => handlePressSelect(num)}
                      disabled={isSubmitting}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.pressChipText,
                          { color: pc.bg },
                          isActive && { color: "#fff" },
                        ]}
                      >
                        P{num}
                      </Text>
                      {isActive && (
                        <Ionicons name="checkmark" size={14} color="#fff" />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Quantity Inputs — side by side */}
              <View style={styles.qtyRow}>
                {/* Good Quantity */}
                {(!isEditMode || !initialData?.isBGrade) && (
                  <View style={[styles.qtyInputBlock, styles.qtyInputGood]}>
                    <View style={styles.qtyInputHeader}>
                      <Ionicons name="checkmark-circle" size={14} color="#10B981" />
                      <Text style={styles.inputLabel}>GOOD</Text>
                    </View>
                    <TextInput
                      style={styles.bigInput}
                      keyboardType="number-pad"
                      placeholder="0"
                      placeholderTextColor="#CBD5E1"
                      value={prodQty}
                      onChangeText={setProdQty}
                      editable={!isSubmitting}
                      selectTextOnFocus
                      returnKeyType="done"
                      autoFocus={!isEditMode}
                    />
                  </View>
                )}

                {/* B-Grade Quantity */}
                {(!isEditMode || initialData?.isBGrade) && (
                  <View style={[styles.qtyInputBlock, styles.qtyInputBGrade]}>
                    <View style={styles.qtyInputHeader}>
                      <Ionicons name="alert-circle" size={14} color="#F59E0B" />
                      <Text style={styles.inputLabel}>B-GRADE</Text>
                    </View>
                    <TextInput
                      style={styles.bigInput}
                      keyboardType="number-pad"
                      placeholder="0"
                      placeholderTextColor="#CBD5E1"
                      value={bGradeQty}
                      onChangeText={setBGradeQty}
                      editable={!isSubmitting}
                      selectTextOnFocus
                      returnKeyType="done"
                      autoFocus={isEditMode && !!initialData?.isBGrade}
                    />
                  </View>
                )}
              </View>
            </View>
          )}

          {/* ── Action Bar ── */}
          <View style={styles.actionBar}>
            {isEditMode && onDelete && (
              <TouchableOpacity
                style={styles.deleteBtn}
                onPress={onDelete}
                disabled={isSubmitting}
                activeOpacity={0.7}
              >
                <Ionicons name="trash-outline" size={18} color="#EF4444" />
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={onClose}
              disabled={isSubmitting}
              activeOpacity={0.7}
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.submitBtn,
                activePressColor && { backgroundColor: activePressColor.bg },
                isFromStock && styles.submitBtnStock,
                !isFormValid && styles.submitBtnDisabled,
              ]}
              onPress={handlePressSave}
              disabled={!isFormValid || isSubmitting}
              activeOpacity={0.7}
            >
              {isSubmitting ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <Text style={styles.submitBtnText}>
                  {isFromStock ? "Add Stock" : isEditMode ? "Update" : "Log Production"}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export default memo(ProductionModal);

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(15, 23, 42, 0.5)",
  },
  sheetWrapper: {
    flex: 1,
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: "#fff",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingBottom: Platform.OS === "ios" ? 34 : 16,
    elevation: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
  },
  dragHandleRow: {
    alignItems: "center",
    paddingTop: 10,
    paddingBottom: 6,
  },
  dragHandle: {
    width: 36,
    height: 4,
    backgroundColor: "#CBD5E1",
    borderRadius: 2,
  },

  // Item header
  itemHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 12,
    backgroundColor: "#0F172A",
    marginHorizontal: 16,
    borderRadius: 12,
  },
  itemHeaderStock: {
    backgroundColor: "#7C3AED",
  },
  itemHeaderLeft: {
    flex: 1,
    marginRight: 12,
  },
  itemHeaderTitle: {
    fontSize: 15,
    fontWeight: "900",
    color: "#fff",
    letterSpacing: 0.3,
  },
  itemHeaderSub: {
    fontSize: 10,
    color: "#94A3B8",
    fontWeight: "600",
    marginTop: 2,
  },
  gradeBadge: {
    backgroundColor: "#3B82F6",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  gradeBadgeStock: {
    backgroundColor: "#A78BFA",
  },
  gradeBadgeText: {
    color: "#fff",
    fontSize: 12,
    fontWeight: "900",
  },

  // Stock mode
  stockContent: {
    padding: 20,
    gap: 16,
  },
  stockAvailable: {
    alignItems: "center",
    backgroundColor: "#F5F3FF",
    borderRadius: 12,
    paddingVertical: 16,
    borderWidth: 1,
    borderColor: "#DDD6FE",
  },
  stockAvailLabel: {
    fontSize: 9,
    fontWeight: "800",
    color: "#7C3AED",
    letterSpacing: 1,
  },
  stockAvailValue: {
    fontSize: 42,
    fontWeight: "900",
    color: "#7C3AED",
    marginTop: 2,
  },
  stockInputWrap: {
    gap: 8,
  },

  // Production mode
  productionContent: {
    padding: 20,
    gap: 16,
  },
  inputLabel: {
    fontSize: 9,
    fontWeight: "900",
    color: "#64748B",
    letterSpacing: 1,
  },
  pressRow: {
    flexDirection: "row",
    gap: 10,
  },
  pressChip: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 2,
    backgroundColor: "#F8FAFC",
  },
  pressChipText: {
    fontSize: 16,
    fontWeight: "900",
  },
  qtyRow: {
    flexDirection: "row",
    gap: 12,
  },
  qtyInputBlock: {
    flex: 1,
    borderRadius: 14,
    padding: 14,
    borderWidth: 2,
  },
  qtyInputGood: {
    backgroundColor: "#F0FDF4",
    borderColor: "#BBF7D0",
  },
  qtyInputBGrade: {
    backgroundColor: "#FFFBEB",
    borderColor: "#FDE68A",
  },
  qtyInputHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 8,
  },
  bigInput: {
    fontSize: 36,
    fontWeight: "900",
    color: "#0F172A",
    textAlign: "center",
    padding: 0,
    minHeight: 46,
  },

  // Action bar
  actionBar: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 20,
    paddingTop: 4,
    alignItems: "center",
  },
  deleteBtn: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    justifyContent: "center",
    alignItems: "center",
  },
  cancelBtn: {
    height: 48,
    paddingHorizontal: 20,
    borderRadius: 12,
    backgroundColor: "#F1F5F9",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#64748B",
  },
  submitBtn: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    backgroundColor: "#10B981",
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
  },
  submitBtnStock: {
    backgroundColor: "#8B5CF6",
  },
  submitBtnDisabled: {
    backgroundColor: "#CBD5E1",
  },
  submitBtnText: {
    fontSize: 14,
    fontWeight: "900",
    color: "#fff",
    letterSpacing: 0.3,
  },
});
