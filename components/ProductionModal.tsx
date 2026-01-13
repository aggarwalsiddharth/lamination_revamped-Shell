import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

interface ProductionModalProps {
  visible: boolean;
  onClose: () => void;
  onSave: (data: {
    pressNo: number;
    prodQty: string;
    bGradeQty: string;
  }) => void;
  onDelete?: () => void;
  selectedItem: {
    grade: string;
    paper1_code: string;
    paper2_code: string;
    board_category: string;
    thickness: string;
    size: string;
    finish: string;
  } | null;
  isSubmitting: boolean;
  initialData?: {
    id: number;
    pressNo: number;
    qty: string;
    isBGrade: boolean;
  } | null;
}

export default function ProductionModal({
  visible,
  onClose,
  onSave,
  onDelete,
  selectedItem,
  isSubmitting,
  initialData,
}: ProductionModalProps) {
  const [pressNo, setPressNo] = useState<number | null>(null);
  const [prodQty, setProdQty] = useState("");
  const [bGradeQty, setBGradeQty] = useState("");

  const isEditMode = !!initialData;

  // Initialize data only when the modal is opened
  useEffect(() => {
    if (visible) {
      if (initialData) {
        setPressNo(initialData.pressNo);
        if (initialData.isBGrade) {
          setProdQty("");
          setBGradeQty(initialData.qty);
        } else {
          setProdQty(initialData.qty);
          setBGradeQty("");
        }
      } else {
        setPressNo(null);
        setProdQty("");
        setBGradeQty("");
      }
    }
  }, [visible, initialData]);

  const handlePressSave = () => {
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

    onSave({ pressNo, prodQty: pQty, bGradeQty: bQty });
  };

  const isFormValid =
    pressNo !== null && (prodQty.length > 0 || bGradeQty.length > 0);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.modalOverlay}
        keyboardVerticalOffset={0}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={onClose}
        />
        <View style={styles.modalContent}>
            {/* Header - Fixed */}
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>
                  {isEditMode ? "Edit Entry" : "New Production Entry"}
                </Text>
                <Text style={styles.modalSubtitle}>
                  {isEditMode
                    ? "Modify existing production record"
                    : "Fill details for current shift"}
                </Text>
              </View>
              <TouchableOpacity
                onPress={onClose}
                disabled={isSubmitting}
                style={styles.closeBtn}
              >
                <Ionicons name="close" size={24} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.scrollBody}
            >
              {/* Item Context Card */}
              <View style={styles.contextCard}>
                <View style={styles.contextIcon}>
                  <Ionicons name="layers" size={20} color="#3B82F6" />
                </View>
                <View style={styles.contextInfo}>
                  <Text style={styles.contextTitle}>
                    {selectedItem?.paper1_code} / {selectedItem?.paper2_code}
                  </Text>
                  <Text style={styles.contextSpecs}>
                    {selectedItem?.board_category} {selectedItem?.thickness}mm •{" "}
                    {selectedItem?.size} • {selectedItem?.finish}
                  </Text>
                </View>
                <View style={styles.gradeBadge}>
                  <Text style={styles.gradeText}>
                    {initialData?.isBGrade ? "C" : selectedItem?.grade || "A"}
                  </Text>
                </View>
              </View>

              <View style={styles.formSection}>
                {/* Press Selector */}
                <View style={styles.section}>
                  <Text style={styles.sectionLabel}>
                    ASSIGN MACHINE (PRESS)
                  </Text>
                  <View style={styles.pressGrid}>
                    {[1, 2, 3, 4].map((num) => (
                      <TouchableOpacity
                        key={num}
                        activeOpacity={0.7}
                        style={[
                          styles.pressBtn,
                          pressNo === num && styles.pressBtnActive,
                        ]}
                        onPress={() => setPressNo(num)}
                        disabled={isSubmitting}
                      >
                        <Ionicons
                          name="hardware-chip"
                          size={18}
                          color={pressNo === num ? "#fff" : "#94A3B8"}
                          style={{ marginBottom: 4 }}
                        />
                        <Text
                          style={[
                            styles.pressText,
                            pressNo === num && styles.pressTextActive,
                          ]}
                        >
                          P{num}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>

                {/* Quantity Inputs */}
                <View style={styles.inputRow}>
                  {(!isEditMode || !initialData?.isBGrade) && (
                    <View style={[styles.inputBox, styles.inputBoxSuccess]}>
                      <View style={styles.inputHeader}>
                        <Ionicons
                          name="checkmark-circle"
                          size={16}
                          color="#10B981"
                        />
                        <Text style={styles.inputLabel}>GOOD QTY</Text>
                      </View>
                      <TextInput
                        style={styles.input}
                        keyboardType="number-pad"
                        placeholder="0"
                        value={prodQty}
                        onChangeText={setProdQty}
                        editable={!isSubmitting}
                        placeholderTextColor="#CBD5E1"
                        selectTextOnFocus
                        returnKeyType="done"
                      />
                    </View>
                  )}

                  {(!isEditMode || initialData?.isBGrade) && (
                    <View style={[styles.inputBox, styles.inputBoxWarning]}>
                      <View style={styles.inputHeader}>
                        <Ionicons
                          name="alert-circle"
                          size={16}
                          color="#F59E0B"
                        />
                        <Text style={styles.inputLabel}>B-GRADE</Text>
                      </View>
                      <TextInput
                        style={styles.input}
                        keyboardType="number-pad"
                        placeholder="0"
                        value={bGradeQty}
                        onChangeText={setBGradeQty}
                        editable={!isSubmitting}
                        placeholderTextColor="#CBD5E1"
                        selectTextOnFocus
                        returnKeyType="done"
                      />
                    </View>
                  )}
                </View>

                {/* Action Buttons */}
                <View style={styles.actionRow}>
                  {isEditMode && onDelete && (
                    <TouchableOpacity
                      style={styles.deleteBtn}
                      onPress={onDelete}
                      disabled={isSubmitting}
                    >
                      <Ionicons
                        name="trash-outline"
                        size={24}
                        color="#EF4444"
                      />
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={[
                      styles.saveBtn,
                      !isFormValid && styles.saveBtnDisabled,
                      isSubmitting && { opacity: 0.8 },
                      isEditMode && { flex: 1, marginLeft: 12 },
                    ]}
                    onPress={handlePressSave}
                    disabled={isSubmitting || !isFormValid}
                  >
                    {isSubmitting ? (
                      <ActivityIndicator color="#fff" />
                    ) : (
                      <>
                        <Text style={styles.saveBtnText}>
                          {isEditMode ? "Update Entry" : "Log Production"}
                        </Text>
                        <Ionicons
                          name="arrow-forward"
                          size={18}
                          color="#fff"
                          style={{ marginLeft: 8 }}
                        />
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    justifyContent: "flex-end",
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(15, 23, 42, 0.6)",
  },
  modalContent: {
    backgroundColor: "#fff",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 20,
    paddingTop: 12,
    maxHeight: "85%",
    elevation: 10,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  closeBtn: {
    padding: 6,
    backgroundColor: "#F1F5F9",
    borderRadius: 10,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: "#0F172A",
    letterSpacing: -0.3,
  },
  modalSubtitle: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 1,
    fontWeight: "500",
  },
  scrollBody: {
    paddingBottom: 16,
  },
  contextCard: {
    flexDirection: "row",
    backgroundColor: "#F8FAFC",
    borderRadius: 14,
    padding: 10,
    alignItems: "center",
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  contextIcon: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: "#DBEAFE",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 10,
  },
  contextInfo: { flex: 1 },
  contextTitle: { fontSize: 14, fontWeight: "700", color: "#1E293B" },
  contextSpecs: { fontSize: 10, color: "#64748B", marginTop: 1 },
  gradeBadge: {
    backgroundColor: "#0F172A",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  gradeText: { color: "#fff", fontSize: 12, fontWeight: "800" },

  formSection: { gap: 16 },
  section: {},
  sectionLabel: {
    fontSize: 9,
    fontWeight: "800",
    color: "#94A3B8",
    marginBottom: 10,
    letterSpacing: 0.8,
  },
  pressGrid: { flexDirection: "row", gap: 10 },
  pressBtn: {
    flex: 1,
    height: 54,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: "#E2E8F0",
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#fff",
  },
  pressBtnActive: {
    backgroundColor: "#0F172A",
    borderColor: "#0F172A",
  },
  pressText: { fontSize: 15, fontWeight: "800", color: "#64748B" },
  pressTextActive: { color: "#fff" },

  inputRow: { flexDirection: "row", gap: 12 },
  inputBox: {
    flex: 1,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1.5,
  },
  inputBoxSuccess: {
    backgroundColor: "#F0FDF4",
    borderColor: "#DCFCE7",
  },
  inputBoxWarning: {
    backgroundColor: "#FFFBEB",
    borderColor: "#FEF3C7",
  },
  inputHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 8,
  },
  inputLabel: {
    fontSize: 10,
    fontWeight: "800",
    color: "#475569",
    letterSpacing: 0.5,
  },
  input: {
    fontSize: 28,
    fontWeight: "800",
    color: "#0F172A",
    padding: 0,
    textAlign: "center",
  },

  actionRow: { flexDirection: "row", alignItems: "center", marginTop: 8 },
  saveBtn: {
    height: 54,
    backgroundColor: "#0F172A",
    borderRadius: 16,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    flex: 1,
  },
  saveBtnDisabled: {
    backgroundColor: "#E2E8F0",
  },
  saveBtnText: { color: "#fff", fontSize: 15, fontWeight: "700" },
  deleteBtn: {
    width: 54,
    height: 54,
    backgroundColor: "#FEF2F2",
    borderRadius: 16,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: "#FECACA",
  },
});
