import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState, memo, useCallback } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { supabase } from "../lib/supabase";

type ProductionPayload = {
  board_category: string;
  thickness: string;
  size: string;
  finish: string;
  grade: string;
  paper1_code: string;
  paper2_code: string;
  pressNo: number;
  prodQty: string;
  bGradeQty: string;
  approved_by?: string;
};

interface StockProductionModalProps {
  visible: boolean;
  onClose: () => void;
  onSave: (data: ProductionPayload) => void;
  onSaveToStock?: (data: ProductionPayload) => void;
  isSubmitting: boolean;
  piNumber?: string; // If provided, it's for an order; otherwise it's for stock
}

interface DropdownOptions {
  boardCategories: string[];
  thicknesses: string[];
  sizes: string[];
  finishes: string[];
  grades: string[];
  papers: { code: string; name: string }[];
}

function StockProductionModal({
  visible,
  onClose,
  onSave,
  onSaveToStock,
  isSubmitting,
  piNumber,
}: StockProductionModalProps) {
  const [step, setStep] = useState(1);
  const [boardCategory, setBoardCategory] = useState("");
  const [thickness, setThickness] = useState("");
  const [size, setSize] = useState("");
  const [finish, setFinish] = useState("");
  const [grade, setGrade] = useState("");
  const [paper1Code, setPaper1Code] = useState("");
  const [paper2Code, setPaper2Code] = useState("");
  const [isBSL, setIsBSL] = useState(true);
  const [pressNo, setPressNo] = useState<number | null>(null);
  const [prodQty, setProdQty] = useState("");
  const [bGradeQty, setBGradeQty] = useState("");
  const [paperSearch, setPaperSearch] = useState("");
  const [approvedBy, setApprovedBy] = useState("");
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [options, setOptions] = useState<DropdownOptions>({
    boardCategories: [],
    thicknesses: [],
    sizes: [],
    finishes: [],
    grades: [],
    papers: [],
  });

  // Fetch dropdown options from database
  const fetchDropdownOptions = useCallback(async () => {
    setLoadingOptions(true);
    try {
      const [
        categoriesRes,
        thicknessesRes,
        sizesRes,
        finishesRes,
        gradesRes,
        papersRes,
      ] = await Promise.all([
        supabase.from("board_categories_for_app_use").select("name"),
        supabase.from("thicknesses_for_app_use").select("value"),
        supabase.from("sizes_for_app_use").select("name"),
        supabase.from("finishes_for_app_use").select("name"),
        supabase.from("grades_for_app_use").select("name"),
        supabase.from("det_paper_stock_duplicate").select("paper_code, paper_name"),
      ]);

      setOptions({
        boardCategories: categoriesRes.data?.map((c) => c.name) || [],
        thicknesses: thicknessesRes.data?.map((t) => t.value.toString()) || [],
        sizes: sizesRes.data?.map((s) => s.name) || [],
        finishes: finishesRes.data?.map((f) => f.name) || [],
        grades: gradesRes.data?.map((g) => g.name) || [],
        papers:
          papersRes.data?.map((p) => ({
            code: p.paper_code,
            name: p.paper_name || p.paper_code,
          })) || [],
      });
    } catch (error) {
      console.error("Error fetching dropdown options:", error);
    } finally {
      setLoadingOptions(false);
    }
  }, []);

  // Reset state when modal opens
  useEffect(() => {
    if (visible) {
      setStep(1);
      setBoardCategory("");
      setThickness("");
      setSize("");
      setFinish("");
      setGrade("");
      setPaper1Code("");
      setPaper2Code("");
      setIsBSL(true);
      setPressNo(null);
      setProdQty("");
      setBGradeQty("");
      setPaperSearch("");
      setApprovedBy("");
      fetchDropdownOptions();
    }
  }, [visible, fetchDropdownOptions]);

  const filteredPapers = options.papers.filter(
    (p) =>
      p.code.toLowerCase().includes(paperSearch.toLowerCase()) ||
      p.name.toLowerCase().includes(paperSearch.toLowerCase())
  );

  const canProceedStep1 = boardCategory && thickness && size && finish && grade;
  const canProceedStep2 = paper1Code && (isBSL || paper2Code);
  const canSubmit =
    pressNo !== null && (parseInt(prodQty) > 0 || parseInt(bGradeQty) > 0) && (!piNumber || approvedBy);

  const handleNext = () => {
    if (step === 1 && canProceedStep1) {
      setStep(2);
    } else if (step === 2 && canProceedStep2) {
      if (isBSL) {
        setPaper2Code(paper1Code);
      }
      setStep(3);
    }
  };

  const handleBack = () => {
    if (step > 1) {
      setStep(step - 1);
    }
  };

  const handleSubmit = () => {
    if (!canSubmit) {
      Alert.alert("Input Required", "Please select press and enter quantity.");
      return;
    }

    const payload = {
      board_category: boardCategory,
      thickness,
      size,
      finish,
      grade,
      paper1_code: paper1Code,
      paper2_code: isBSL ? paper1Code : paper2Code,
      pressNo: pressNo!,
      prodQty: prodQty || "0",
      bGradeQty: bGradeQty || "0",
      ...(piNumber && approvedBy ? { approved_by: approvedBy } : {}),
    };

    const totalQty = parseInt(payload.prodQty) + parseInt(payload.bGradeQty);
    const summary = `${totalQty} sheets\n\n${boardCategory} ${thickness}mm ${size}\n${finish} / ${grade}\nPaper: ${paper1Code}${!isBSL ? ` / ${paper2Code}` : " (BSL)"}\nPress: P${pressNo}`;

    if (piNumber) {
      Alert.alert(
        "Where to add production?",
        summary,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "ADD TO STOCK",
            style: "destructive",
            onPress: () => onSaveToStock?.(payload),
          },
          {
            text: `ADD TO ${piNumber}`,
            style: "default",
            onPress: () => onSave(payload),
          },
        ]
      );
    } else {
      Alert.alert(
        "Confirm Production Entry",
        `Add ${summary} to General Stock?`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Add to Stock",
            style: "default",
            onPress: () => onSave(payload),
          },
        ]
      );
    }
  };

  const selectPaper = useCallback(
    (code: string, isPaper1: boolean) => {
      if (isPaper1) {
        setPaper1Code(code);
        if (isBSL) {
          setPaper2Code(code);
        }
      } else {
        setPaper2Code(code);
      }
      setPaperSearch("");
    },
    [isBSL]
  );

  const isForStock = !piNumber;
  const titleText = isForStock ? "Produce for Stock" : `Extra Item: ${piNumber}`;

  if (loadingOptions && visible) {
    return (
      <Modal
        visible={visible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={onClose}
      >
        <View style={styles.centeredModal}>
          <TouchableOpacity
            style={styles.backdrop}
            activeOpacity={1}
            onPress={onClose}
          />
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color="#3B82F6" />
            <Text style={styles.loadingText}>Loading options...</Text>
          </View>
        </View>
      </Modal>
    );
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.centeredModal}>
        <TouchableOpacity
          style={styles.backdrop}
          activeOpacity={1}
          onPress={onClose}
        />

        <View style={styles.popupContainer}>
          {/* Title Bar */}
          <View style={[styles.titleBar, isForStock && styles.titleBarStock]}>
            <View style={styles.titleContent}>
              <Ionicons
                name={isForStock ? "cube-outline" : "add-circle-outline"}
                size={22}
                color="#fff"
              />
              <View style={styles.titleText}>
                <Text style={styles.titleMain}>{titleText}</Text>
                <Text style={styles.titleSub}>
                  Step {step} of 3 -{" "}
                  {step === 1
                    ? "Board Specs"
                    : step === 2
                    ? "Paper Selection"
                    : "Production"}
                </Text>
              </View>
            </View>
            <View style={styles.stepIndicator}>
              {[1, 2, 3].map((s) => (
                <View
                  key={s}
                  style={[
                    styles.stepDot,
                    s === step && styles.stepDotActive,
                    s < step && styles.stepDotCompleted,
                  ]}
                />
              ))}
            </View>
          </View>

          {/* Content Area */}
          <ScrollView style={styles.contentArea} showsVerticalScrollIndicator={false}>
            {step === 1 && (
              <View style={styles.stepContent}>
                {/* Board Category */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>BOARD CATEGORY</Text>
                  <View style={styles.optionRow}>
                    {options.boardCategories.map((cat) => (
                      <TouchableOpacity
                        key={cat}
                        style={[
                          styles.optionButton,
                          boardCategory === cat && styles.optionButtonActive,
                        ]}
                        onPress={() => setBoardCategory(cat)}
                      >
                        <Text
                          style={[
                            styles.optionButtonText,
                            boardCategory === cat && styles.optionButtonTextActive,
                          ]}
                        >
                          {cat}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>

                {/* Thickness */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>THICKNESS (mm)</Text>
                  <View style={styles.optionGrid}>
                    {options.thicknesses.map((t) => (
                      <TouchableOpacity
                        key={t}
                        style={[
                          styles.optionButtonSmall,
                          thickness === t && styles.optionButtonActive,
                        ]}
                        onPress={() => setThickness(t)}
                      >
                        <Text
                          style={[
                            styles.optionButtonText,
                            thickness === t && styles.optionButtonTextActive,
                          ]}
                        >
                          {t}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>

                {/* Size */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>SIZE</Text>
                  <View style={styles.optionGrid}>
                    {options.sizes.map((s) => (
                      <TouchableOpacity
                        key={s}
                        style={[
                          styles.optionButtonSmall,
                          size === s && styles.optionButtonActive,
                        ]}
                        onPress={() => setSize(s)}
                      >
                        <Text
                          style={[
                            styles.optionButtonText,
                            size === s && styles.optionButtonTextActive,
                          ]}
                        >
                          {s}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>

                {/* Finish */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>FINISH</Text>
                  <View style={styles.optionGrid}>
                    {options.finishes.map((f) => (
                      <TouchableOpacity
                        key={f}
                        style={[
                          styles.optionButtonSmall,
                          finish === f && styles.optionButtonActive,
                        ]}
                        onPress={() => setFinish(f)}
                      >
                        <Text
                          style={[
                            styles.optionButtonText,
                            finish === f && styles.optionButtonTextActive,
                          ]}
                        >
                          {f}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>

                {/* Grade */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>GRADE</Text>
                  <View style={styles.optionRow}>
                    {options.grades.map((g) => (
                      <TouchableOpacity
                        key={g}
                        style={[
                          styles.optionButtonSmall,
                          grade === g && styles.optionButtonActive,
                        ]}
                        onPress={() => setGrade(g)}
                      >
                        <Text
                          style={[
                            styles.optionButtonText,
                            grade === g && styles.optionButtonTextActive,
                          ]}
                        >
                          {g}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              </View>
            )}

            {step === 2 && (
              <View style={styles.stepContent}>
                {/* BSL Toggle */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>PAPER TYPE</Text>
                  <View style={styles.optionRow}>
                    <TouchableOpacity
                      style={[
                        styles.optionButton,
                        isBSL && styles.optionButtonActive,
                      ]}
                      onPress={() => {
                        setIsBSL(true);
                        setPaper2Code(paper1Code);
                      }}
                    >
                      <Text
                        style={[
                          styles.optionButtonText,
                          isBSL && styles.optionButtonTextActive,
                        ]}
                      >
                        BSL (Same)
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.optionButton,
                        !isBSL && styles.optionButtonActive,
                      ]}
                      onPress={() => setIsBSL(false)}
                    >
                      <Text
                        style={[
                          styles.optionButtonText,
                          !isBSL && styles.optionButtonTextActive,
                        ]}
                      >
                        Different
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Paper 1 Selection */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>
                    {isBSL ? "PAPER CODE" : "PAPER 1 CODE"}
                  </Text>
                  {paper1Code ? (
                    <TouchableOpacity
                      style={styles.selectedPaper}
                      onPress={() => setPaper1Code("")}
                    >
                      <Text style={styles.selectedPaperCode}>{paper1Code}</Text>
                      <Ionicons name="close-circle" size={20} color="#64748B" />
                    </TouchableOpacity>
                  ) : (
                    <>
                      <View style={styles.searchBox}>
                        <Ionicons name="search" size={16} color="#94A3B8" />
                        <TextInput
                          style={styles.searchInput}
                          placeholder="Search paper..."
                          value={paperSearch}
                          onChangeText={setPaperSearch}
                          placeholderTextColor="#94A3B8"
                        />
                      </View>
                      <ScrollView
                        style={styles.paperList}
                        nestedScrollEnabled
                        showsVerticalScrollIndicator={false}
                      >
                        {filteredPapers.slice(0, 10).map((p) => (
                          <TouchableOpacity
                            key={p.code}
                            style={styles.paperItem}
                            onPress={() => selectPaper(p.code, true)}
                          >
                            <Text style={styles.paperItemCode}>{p.code}</Text>
                            <Text style={styles.paperItemName} numberOfLines={1}>
                              {p.name}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    </>
                  )}
                </View>

                {/* Paper 2 Selection (only if not BSL) */}
                {!isBSL && (
                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>PAPER 2 CODE</Text>
                    {paper2Code ? (
                      <TouchableOpacity
                        style={styles.selectedPaper}
                        onPress={() => setPaper2Code("")}
                      >
                        <Text style={styles.selectedPaperCode}>{paper2Code}</Text>
                        <Ionicons name="close-circle" size={20} color="#64748B" />
                      </TouchableOpacity>
                    ) : (
                      <>
                        <View style={styles.searchBox}>
                          <Ionicons name="search" size={16} color="#94A3B8" />
                          <TextInput
                            style={styles.searchInput}
                            placeholder="Search paper..."
                            value={paperSearch}
                            onChangeText={setPaperSearch}
                            placeholderTextColor="#94A3B8"
                          />
                        </View>
                        <ScrollView
                          style={styles.paperList}
                          nestedScrollEnabled
                          showsVerticalScrollIndicator={false}
                        >
                          {filteredPapers.slice(0, 10).map((p) => (
                            <TouchableOpacity
                              key={p.code}
                              style={styles.paperItem}
                              onPress={() => selectPaper(p.code, false)}
                            >
                              <Text style={styles.paperItemCode}>{p.code}</Text>
                              <Text style={styles.paperItemName} numberOfLines={1}>
                                {p.name}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </ScrollView>
                      </>
                    )}
                  </View>
                )}
              </View>
            )}

            {step === 3 && (
              <View style={styles.stepContent}>
                {/* Summary */}
                <View style={styles.summaryBox}>
                  <Text style={styles.summaryTitle}>PRODUCTION SUMMARY</Text>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Board:</Text>
                    <Text style={styles.summaryValue}>
                      {boardCategory} {thickness}mm {size}
                    </Text>
                  </View>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Finish/Grade:</Text>
                    <Text style={styles.summaryValue}>
                      {finish} / {grade}
                    </Text>
                  </View>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Paper:</Text>
                    <Text style={styles.summaryValue}>
                      {isBSL ? `${paper1Code} (BSL)` : `${paper1Code} / ${paper2Code}`}
                    </Text>
                  </View>
                </View>

                {/* Press Selection */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>SELECT PRESS</Text>
                  <View style={styles.pressRow}>
                    {[1, 2, 3, 4].map((num) => (
                      <TouchableOpacity
                        key={num}
                        style={[
                          styles.pressButton,
                          pressNo === num && styles.pressButtonActive,
                        ]}
                        onPress={() => setPressNo(num)}
                      >
                        <Text
                          style={[
                            styles.pressButtonText,
                            pressNo === num && styles.pressButtonTextActive,
                          ]}
                        >
                          P{num}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>

                {/* Quantity Inputs */}
                <View style={styles.quantityRow}>
                  <View style={styles.quantityBlock}>
                    <View style={styles.quantityHeader}>
                      <Ionicons name="checkmark-circle" size={16} color="#10B981" />
                      <Text style={styles.quantityLabel}>GOOD QTY</Text>
                    </View>
                    <TextInput
                      style={styles.quantityInput}
                      keyboardType="number-pad"
                      placeholder="0"
                      placeholderTextColor="#CBD5E1"
                      value={prodQty}
                      onChangeText={setProdQty}
                      editable={!isSubmitting}
                    />
                  </View>
                  <View style={[styles.quantityBlock, styles.quantityBlockWarning]}>
                    <View style={styles.quantityHeader}>
                      <Ionicons name="alert-circle" size={16} color="#F59E0B" />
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
                    />
                  </View>
                </View>

                {/* Approved By - only for extra items */}
                {piNumber && (
                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>APPROVED BY</Text>
                    <View style={styles.optionGrid}>
                      {["Siddharth", "Sales", "Party"].map((name) => (
                        <TouchableOpacity
                          key={name}
                          style={[
                            styles.optionButtonSmall,
                            approvedBy === name && styles.optionButtonActive,
                          ]}
                          onPress={() => setApprovedBy(approvedBy === name ? "" : name)}
                        >
                          <Text
                            style={[
                              styles.optionButtonText,
                              approvedBy === name && styles.optionButtonTextActive,
                            ]}
                          >
                            {name}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                )}
              </View>
            )}
          </ScrollView>

          {/* Action Buttons */}
          <View style={styles.actionButtons}>
            {step > 1 && (
              <TouchableOpacity
                style={styles.backButton}
                onPress={handleBack}
                disabled={isSubmitting}
              >
                <Ionicons name="arrow-back" size={20} color="#64748B" />
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={styles.cancelButton}
              onPress={onClose}
              disabled={isSubmitting}
            >
              <Text style={styles.cancelButtonText}>CANCEL</Text>
            </TouchableOpacity>

            {step < 3 ? (
              <TouchableOpacity
                style={[
                  styles.nextButton,
                  !(step === 1 ? canProceedStep1 : canProceedStep2) &&
                    styles.nextButtonDisabled,
                ]}
                onPress={handleNext}
                disabled={!(step === 1 ? canProceedStep1 : canProceedStep2)}
              >
                <Text style={styles.nextButtonText}>NEXT</Text>
                <Ionicons name="arrow-forward" size={18} color="#fff" />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[
                  styles.submitButton,
                  !canSubmit && styles.submitButtonDisabled,
                ]}
                onPress={handleSubmit}
                disabled={!canSubmit || isSubmitting}
              >
                {isSubmitting ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <>
                    <Ionicons name="checkmark-circle" size={18} color="#fff" />
                    <Text style={styles.submitButtonText}>SUBMIT</Text>
                  </>
                )}
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

export default memo(StockProductionModal);

const styles = StyleSheet.create({
  centeredModal: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(15, 23, 42, 0.75)",
  },
  loadingContainer: {
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 32,
    alignItems: "center",
    gap: 16,
  },
  loadingText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#64748B",
  },
  popupContainer: {
    width: "100%",
    maxWidth: 480,
    maxHeight: "85%",
    backgroundColor: "#fff",
    borderRadius: 20,
    overflow: "hidden",
    elevation: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
  },
  titleBar: {
    backgroundColor: "#3B82F6",
    paddingVertical: 14,
    paddingHorizontal: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  titleBarStock: {
    backgroundColor: "#8B5CF6",
  },
  titleContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
  },
  titleText: {
    flex: 1,
  },
  titleMain: {
    fontSize: 15,
    fontWeight: "900",
    color: "#fff",
  },
  titleSub: {
    fontSize: 10,
    color: "rgba(255,255,255,0.7)",
    fontWeight: "600",
    marginTop: 1,
  },
  stepIndicator: {
    flexDirection: "row",
    gap: 6,
  },
  stepDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "rgba(255,255,255,0.3)",
  },
  stepDotActive: {
    backgroundColor: "#fff",
    width: 20,
  },
  stepDotCompleted: {
    backgroundColor: "rgba(255,255,255,0.7)",
  },
  contentArea: {
    padding: 16,
    maxHeight: 400,
  },
  stepContent: {
    gap: 16,
  },
  fieldGroup: {
    gap: 8,
  },
  fieldLabel: {
    fontSize: 10,
    fontWeight: "900",
    color: "#64748B",
    letterSpacing: 0.8,
  },
  optionRow: {
    flexDirection: "row",
    gap: 8,
  },
  optionGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  optionButton: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 12,
    backgroundColor: "#F8FAFC",
    borderRadius: 10,
    borderWidth: 2,
    borderColor: "#E2E8F0",
    alignItems: "center",
  },
  optionButtonSmall: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    backgroundColor: "#F8FAFC",
    borderRadius: 8,
    borderWidth: 2,
    borderColor: "#E2E8F0",
    alignItems: "center",
    minWidth: 60,
  },
  optionButtonActive: {
    backgroundColor: "#0F172A",
    borderColor: "#0F172A",
  },
  optionButtonText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#64748B",
  },
  optionButtonTextActive: {
    color: "#fff",
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 12,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: "#1E293B",
    fontWeight: "500",
    padding: 0,
  },
  paperList: {
    maxHeight: 150,
    backgroundColor: "#F8FAFC",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  paperItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
    gap: 10,
  },
  paperItemCode: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0F172A",
    minWidth: 80,
  },
  paperItemName: {
    flex: 1,
    fontSize: 11,
    color: "#64748B",
    fontWeight: "500",
  },
  selectedPaper: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#DBEAFE",
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: "#3B82F6",
  },
  selectedPaperCode: {
    fontSize: 15,
    fontWeight: "900",
    color: "#1E40AF",
  },
  summaryBox: {
    backgroundColor: "#F8FAFC",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    gap: 8,
  },
  summaryTitle: {
    fontSize: 10,
    fontWeight: "900",
    color: "#64748B",
    letterSpacing: 0.8,
    marginBottom: 4,
  },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  summaryLabel: {
    fontSize: 11,
    fontWeight: "600",
    color: "#94A3B8",
  },
  summaryValue: {
    fontSize: 12,
    fontWeight: "800",
    color: "#0F172A",
  },
  pressRow: {
    flexDirection: "row",
    gap: 10,
  },
  pressButton: {
    flex: 1,
    paddingVertical: 14,
    backgroundColor: "#F8FAFC",
    borderRadius: 10,
    borderWidth: 2,
    borderColor: "#E2E8F0",
    alignItems: "center",
  },
  pressButtonActive: {
    backgroundColor: "#0F172A",
    borderColor: "#0F172A",
  },
  pressButtonText: {
    fontSize: 16,
    fontWeight: "900",
    color: "#64748B",
  },
  pressButtonTextActive: {
    color: "#fff",
  },
  quantityRow: {
    flexDirection: "row",
    gap: 12,
  },
  quantityBlock: {
    flex: 1,
    backgroundColor: "#F0FDF4",
    borderWidth: 2,
    borderColor: "#BBF7D0",
    borderRadius: 12,
    padding: 12,
  },
  quantityBlockWarning: {
    backgroundColor: "#FFFBEB",
    borderColor: "#FDE68A",
  },
  quantityHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 8,
  },
  quantityLabel: {
    fontSize: 10,
    fontWeight: "900",
    color: "#475569",
    letterSpacing: 0.5,
  },
  quantityInput: {
    fontSize: 28,
    fontWeight: "900",
    color: "#0F172A",
    textAlign: "center",
    padding: 0,
    minHeight: 36,
  },
  actionButtons: {
    flexDirection: "row",
    gap: 10,
    padding: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
  },
  backButton: {
    width: 48,
    height: 48,
    backgroundColor: "#F1F5F9",
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2,
    borderColor: "#E2E8F0",
  },
  cancelButton: {
    flex: 1,
    height: 48,
    backgroundColor: "#F1F5F9",
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2,
    borderColor: "#E2E8F0",
  },
  cancelButtonText: {
    fontSize: 13,
    fontWeight: "900",
    color: "#64748B",
    letterSpacing: 0.5,
  },
  nextButton: {
    flex: 1.5,
    height: 48,
    backgroundColor: "#3B82F6",
    borderRadius: 12,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
  },
  nextButtonDisabled: {
    backgroundColor: "#CBD5E1",
  },
  nextButtonText: {
    fontSize: 13,
    fontWeight: "900",
    color: "#fff",
    letterSpacing: 0.5,
  },
  submitButton: {
    flex: 1.5,
    height: 48,
    backgroundColor: "#10B981",
    borderRadius: 12,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
  },
  submitButtonDisabled: {
    backgroundColor: "#CBD5E1",
  },
  submitButtonText: {
    fontSize: 13,
    fontWeight: "900",
    color: "#fff",
    letterSpacing: 0.5,
  },
});
