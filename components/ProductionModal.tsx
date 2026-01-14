import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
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
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.centeredModal}
      >
        {/* Backdrop */}
        <TouchableOpacity
          style={styles.backdrop}
          activeOpacity={1}
          onPress={onClose}
        />

        {/* Popup Container */}
        <View style={styles.popupContainer}>
          {/* Title Bar with Item Details */}
          <View style={styles.titleBar}>
            <View style={styles.titleContent}>
              <Ionicons name="cube-outline" size={22} color="#fff" />
              <View style={styles.titleText}>
                <Text style={styles.titleMain}>
                  {selectedItem?.paper1_code === selectedItem?.paper2_code
                    ? `${selectedItem?.paper1_code} (BSL)`
                    : `${selectedItem?.paper1_code} / ${selectedItem?.paper2_code}`}
                </Text>
                <Text style={styles.titleSub}>
                  {selectedItem?.board_category} {selectedItem?.thickness}mm • {selectedItem?.size}
                </Text>
              </View>
            </View>
            <View style={styles.titleBadge}>
              <Text style={styles.titleBadgeText}>
                {initialData?.isBGrade ? "C" : selectedItem?.grade || "A"}
              </Text>
            </View>
          </View>

          {/* Main Content Area */}
          <View style={styles.contentArea}>
            {/* Left Side - Press Selection */}
            <View style={styles.leftSection}>
              <Text style={styles.sectionLabel}>SELECT PRESS</Text>
              <View style={styles.pressColumn}>
                {[1, 2, 3, 4].map((num) => (
                  <TouchableOpacity
                    key={num}
                    style={[
                      styles.pressButton,
                      pressNo === num && styles.pressButtonActive,
                    ]}
                    onPress={() => setPressNo(num)}
                    disabled={isSubmitting}
                    activeOpacity={0.7}
                  >
                    <View style={styles.pressButtonContent}>
                      <Ionicons
                        name="hardware-chip-outline"
                        size={24}
                        color={pressNo === num ? "#fff" : "#64748B"}
                      />
                      <Text
                        style={[
                          styles.pressButtonText,
                          pressNo === num && styles.pressButtonTextActive,
                        ]}
                      >
                        PRESS {num}
                      </Text>
                    </View>
                    {pressNo === num && (
                      <Ionicons
                        name="checkmark-circle"
                        size={20}
                        color="#10B981"
                        style={styles.pressCheckIcon}
                      />
                    )}
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* Right Side - Quantity Inputs */}
            <View style={styles.rightSection}>
              <Text style={styles.sectionLabel}>ENTER QUANTITY</Text>

              {/* Good Quantity */}
              {(!isEditMode || !initialData?.isBGrade) && (
                <View style={styles.quantityBlock}>
                  <View style={styles.quantityHeader}>
                    <Ionicons name="checkmark-circle" size={18} color="#10B981" />
                    <Text style={styles.quantityLabel}>GOOD QUALITY</Text>
                  </View>
                  <TextInput
                    style={styles.quantityInput}
                    keyboardType="number-pad"
                    placeholder="0"
                    placeholderTextColor="#CBD5E1"
                    value={prodQty}
                    onChangeText={setProdQty}
                    editable={!isSubmitting}
                    selectTextOnFocus
                    returnKeyType="done"
                  />
                </View>
              )}

              {/* B-Grade Quantity */}
              {(!isEditMode || initialData?.isBGrade) && (
                <View style={[styles.quantityBlock, styles.quantityBlockWarning]}>
                  <View style={styles.quantityHeader}>
                    <Ionicons name="alert-circle" size={18} color="#F59E0B" />
                    <Text style={styles.quantityLabel}>B-GRADE</Text>
                  </View>
                  <TextInput
                    style={styles.quantityInput}
                    keyboardType="number-pad"
                    placeholder="0"
                    placeholderTextColor="#CBD5E1"
                    value={bGradeQty}
                    onChangeText={setBGradeQty}
                    editable={!isSubmitting}
                    selectTextOnFocus
                    returnKeyType="done"
                  />
                </View>
              )}
            </View>
          </View>

          {/* Bottom Action Buttons */}
          <View style={styles.actionButtons}>
            {isEditMode && onDelete && (
              <TouchableOpacity
                style={styles.deleteButton}
                onPress={onDelete}
                disabled={isSubmitting}
                activeOpacity={0.7}
              >
                <Ionicons name="trash-outline" size={20} color="#fff" />
                <Text style={styles.deleteButtonText}>DELETE</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[
                styles.cancelButton,
                isEditMode && onDelete && { flex: 1 },
              ]}
              onPress={onClose}
              disabled={isSubmitting}
              activeOpacity={0.7}
            >
              <Text style={styles.cancelButtonText}>CANCEL</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.submitButton,
                !isFormValid && styles.submitButtonDisabled,
                isEditMode && onDelete && { flex: 1 },
              ]}
              onPress={handlePressSave}
              disabled={!isFormValid || isSubmitting}
              activeOpacity={0.7}
            >
              {isSubmitting ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <>
                  <Ionicons name="checkmark-circle" size={20} color="#fff" />
                  <Text style={styles.submitButtonText}>
                    {isEditMode ? "UPDATE" : "SUBMIT"}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  centeredModal: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(15, 23, 42, 0.75)",
  },
  popupContainer: {
    width: "100%",
    maxWidth: 500,
    backgroundColor: "#fff",
    borderRadius: 20,
    overflow: "hidden",
    elevation: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
  },

  // Title Bar
  titleBar: {
    backgroundColor: "#0F172A",
    paddingVertical: 16,
    paddingHorizontal: 20,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  titleContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    flex: 1,
  },
  titleText: {
    flex: 1,
  },
  titleMain: {
    fontSize: 16,
    fontWeight: "900",
    color: "#fff",
    letterSpacing: 0.5,
  },
  titleSub: {
    fontSize: 11,
    color: "#94A3B8",
    fontWeight: "600",
    marginTop: 2,
  },
  titleBadge: {
    backgroundColor: "#3B82F6",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  titleBadgeText: {
    color: "#fff",
    fontSize: 13,
    fontWeight: "900",
  },

  // Main Content Area
  contentArea: {
    flexDirection: "row",
    padding: 20,
    gap: 16,
    minHeight: 320,
  },

  // Left Section - Press Selection
  leftSection: {
    flex: 1,
  },
  sectionLabel: {
    fontSize: 10,
    fontWeight: "900",
    color: "#64748B",
    letterSpacing: 1,
    marginBottom: 12,
  },
  pressColumn: {
    gap: 10,
  },
  pressButton: {
    backgroundColor: "#F8FAFC",
    borderWidth: 2,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  pressButtonActive: {
    backgroundColor: "#0F172A",
    borderColor: "#0F172A",
  },
  pressButtonContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  pressButtonText: {
    fontSize: 15,
    fontWeight: "900",
    color: "#64748B",
  },
  pressButtonTextActive: {
    color: "#fff",
  },
  pressCheckIcon: {
    position: "absolute",
    top: 6,
    right: 6,
  },

  // Right Section - Quantity Inputs
  rightSection: {
    flex: 1,
  },
  quantityBlock: {
    backgroundColor: "#F0FDF4",
    borderWidth: 2,
    borderColor: "#BBF7D0",
    borderRadius: 12,
    padding: 16,
    marginBottom: 10,
  },
  quantityBlockWarning: {
    backgroundColor: "#FFFBEB",
    borderColor: "#FDE68A",
  },
  quantityHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 12,
  },
  quantityLabel: {
    fontSize: 11,
    fontWeight: "900",
    color: "#475569",
    letterSpacing: 0.5,
  },
  quantityInput: {
    fontSize: 40,
    fontWeight: "900",
    color: "#0F172A",
    textAlign: "center",
    padding: 0,
    minHeight: 50,
  },

  // Bottom Action Buttons
  actionButtons: {
    flexDirection: "row",
    gap: 10,
    padding: 20,
    paddingTop: 0,
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
  },
  cancelButton: {
    flex: 1,
    height: 56,
    backgroundColor: "#F1F5F9",
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2,
    borderColor: "#E2E8F0",
  },
  cancelButtonText: {
    fontSize: 14,
    fontWeight: "900",
    color: "#64748B",
    letterSpacing: 0.5,
  },
  submitButton: {
    flex: 1,
    height: 56,
    backgroundColor: "#10B981",
    borderRadius: 12,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
  },
  submitButtonDisabled: {
    backgroundColor: "#CBD5E1",
  },
  submitButtonText: {
    fontSize: 14,
    fontWeight: "900",
    color: "#fff",
    letterSpacing: 0.5,
  },
  deleteButton: {
    width: 56,
    height: 56,
    backgroundColor: "#EF4444",
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    gap: 4,
  },
  deleteButtonText: {
    fontSize: 8,
    fontWeight: "900",
    color: "#fff",
    letterSpacing: 0.5,
  },
});
