import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  LayoutAnimation,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  UIManager,
  View,
} from "react-native";
import DraggableFlatList, {
  RenderItemParams,
  ScaleDecorator,
} from "react-native-draggable-flatlist";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { supabase } from "../lib/supabase";

if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

// Types
interface Requirement {
  id: string;
  pi_item_id: number;
  db_id?: string;
  pi_number: string;
  party_name: string;
  board_category: string;
  thickness: string;
  size: string;
  finish: string;
  paper1_code: string;
  paper2_code: string;
  pending_boards: number;
  sheets_needed: number;
  original_sheets: number;
  isCustomized: boolean;
  isPlanned: boolean;
  priority_index?: number;
}

interface PaperGroup {
  paper_code: string;
  paper_name: string;
  ac_room_stock: number;
  paper_stock: number;
  requirements: Requirement[];
  total_sheets_needed: number;
}

interface PlannedItem {
  id: string;
  pi_number: string;
  paper_code: string;
  board_specs: any;
  sheets_requested: number;
  actual_sheets_cut?: number;
  status: string;
  end_time?: string;
  party_name?: string;
}

type ViewMode = "by-paper" | "by-order";

export default function PaperPlanningScreen() {
  // State
  const [plannedViewMode, setPlannedViewMode] = useState<ViewMode>("by-order");
  const [availableViewMode, setAvailableViewMode] =
    useState<ViewMode>("by-order");
  const [paperGroups, setPaperGroups] = useState<PaperGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [poolSearch, setPoolSearch] = useState("");
  const [confirmModalVisible, setConfirmModalVisible] = useState(false);
  const [selectedForPlanning, setSelectedForPlanning] = useState<{
    paper_code: string;
    requirement: Requirement;
  } | null>(null);
  const [completedItems, setCompletedItems] = useState<PlannedItem[]>([]);

  useEffect(() => {
    fetchData();

    // Real-time subscription
    const channel = supabase
      .channel("paper-planning-changes")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "paper_production_plan" },
        () => {
          fetchData();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const fetchData = async () => {
    try {
      setRefreshing(true);

      // Fetch all data in parallel
      const [piDataRes, planRes, paperStockRes, completedRes] =
        await Promise.all([
          supabase
            .from("pi_data")
            .select(`pi_number, "party_name_&_address"`)
            .eq("status", "Production"),
          supabase
            .from("paper_production_plan")
            .select("*")
            .in("status", ["planned", "in_progress"])
            .order("priority_index", { ascending: true }),
          supabase.from("det_paper_stock_duplicate").select("*"),
          supabase
            .from("paper_production_plan")
            .select("*")
            .eq("status", "completed")
            .order("end_time", { ascending: false })
            .limit(20), // Get last 20 completed items
        ]);

      const dbPlan = planRes.data || [];
      const activePiNumbers = piDataRes.data?.map((p) => p.pi_number) || [];

      // Fetch items and production logs
      const [itemsRes, logsRes] = await Promise.all([
        supabase.from("pi_items").select("*").in("pi_number", activePiNumbers),
        supabase
          .from("det_production_data_duplicate")
          .select("*")
          .in("pi_number", activePiNumbers),
      ]);

      const items = itemsRes.data || [];
      const logs = logsRes.data || [];
      const paperStock = paperStockRes.data || [];
      const paperMap: Record<string, PaperGroup> = {};

      // Process items to build paper requirements
      items.forEach((item) => {
        const piInfo = piDataRes.data?.find(
          (p) => p.pi_number === item.pi_number
        );
        const shortParty = (piInfo?.["party_name_&_address"] || "Unknown")
          .split(" ")
          .slice(0, 3)
          .join(" ");

        // Calculate produced quantity
        const produced = logs
          .filter(
            (l) =>
              l.pi_number === item.pi_number &&
              l.board_category === item.board_category &&
              parseFloat(l.thickness) === parseFloat(item.thickness) &&
              l.size === item.size &&
              l.finish === item.finish &&
              l.paper1_code === item.paper1_code &&
              l.paper2_code === item.paper2_code &&
              l.grade !== "C"
          )
          .reduce((sum, curr) => sum + curr.total, 0);

        const pendingBoards = Math.max(0, item.quantity - produced);
        if (pendingBoards <= 0) return;

        // Determine paper codes and multipliers
        const codes =
          item.paper1_code === item.paper2_code
            ? [{ code: item.paper1_code, mult: 2 }]
            : [
                { code: item.paper1_code, mult: 1 },
                { code: item.paper2_code, mult: 1 },
              ];

        codes.forEach((p) => {
          if (!p.code || p.code === "-") return;

          // Initialize paper group if not exists
          if (!paperMap[p.code]) {
            const master = paperStock.find((ps) => ps.paper_code === p.code);
            paperMap[p.code] = {
              paper_code: p.code,
              paper_name: master?.paper_name || "Unknown",
              ac_room_stock: master?.ac_room_stock || 0,
              paper_stock: master?.paper_stock || 0,
              requirements: [],
              total_sheets_needed: 0,
            };
          }

          const sheets = pendingBoards * p.mult;
          const reqId = `${item.pi_number}-${item.id}-${p.code}`;

          // Check if this requirement is already in planning
          const dbMatch = dbPlan.find(
            (dp) =>
              dp.pi_number === item.pi_number &&
              dp.paper_code === p.code &&
              dp.board_specs.pi_item_id === item.id
          );

          const requirement: Requirement = {
            id: dbMatch ? dbMatch.id : reqId,
            pi_item_id: item.id,
            db_id: dbMatch ? dbMatch.id : undefined,
            pi_number: item.pi_number,
            party_name: shortParty,
            board_category: item.board_category,
            thickness: item.thickness,
            size: item.size,
            finish: item.finish,
            paper1_code: item.paper1_code,
            paper2_code: item.paper2_code,
            pending_boards: pendingBoards,
            sheets_needed: dbMatch ? dbMatch.sheets_requested : sheets,
            original_sheets: sheets,
            isCustomized: !!dbMatch,
            isPlanned: !!dbMatch,
            priority_index: dbMatch?.priority_index,
          };

          paperMap[p.code].requirements.push(requirement);
          paperMap[p.code].total_sheets_needed += requirement.sheets_needed;
        });
      });

      // Convert to array and sort by total sheets needed
      const groupsArray = Object.values(paperMap).sort(
        (a, b) => b.total_sheets_needed - a.total_sheets_needed
      );

      setPaperGroups(groupsArray);

      // Process completed items
      const completedData = completedRes.data || [];
      const completedPiNumbers = [
        ...new Set(completedData.map((d) => d.pi_number)),
      ];

      if (completedPiNumbers.length > 0) {
        const { data: completedPiData } = await supabase
          .from("pi_data")
          .select(`pi_number, "party_name_&_address"`)
          .in("pi_number", completedPiNumbers);

        const completedPartyMap = new Map(
          completedPiData?.map((p) => [
            p.pi_number,
            p["party_name_&_address"],
          ]) || []
        );

        const completedWithParty = completedData.map((item) => ({
          ...item,
          party_name: completedPartyMap.get(item.pi_number) || "",
        }));

        setCompletedItems(completedWithParty);
      } else {
        setCompletedItems([]);
      }
    } catch (error) {
      console.error("Error fetching data:", error);
      Alert.alert("Error", "Failed to load planning data");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchData();
  };

  const handleAddToPlan = (paper_code: string, requirement: Requirement) => {
    setSelectedForPlanning({ paper_code, requirement });
    setConfirmModalVisible(true);
  };

  const confirmAddToPlan = async () => {
    if (!selectedForPlanning) return;

    const { paper_code, requirement } = selectedForPlanning;

    // Optimistic update
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setPaperGroups((prev) =>
      prev.map((group) => {
        if (group.paper_code !== paper_code) return group;
        return {
          ...group,
          requirements: group.requirements.map((r) =>
            r.id === requirement.id ? { ...r, isPlanned: true } : r
          ),
        };
      })
    );

    setConfirmModalVisible(false);
    setSelectedForPlanning(null);

    // Background sync
    try {
      const { data: maxData, error: maxError } = await supabase
        .from("paper_production_plan")
        .select("priority_index")
        .order("priority_index", { ascending: false })
        .limit(1);

      if (maxError) throw maxError;

      const maxPriority = maxData?.[0]?.priority_index || 0;

      const { error: insertError } = await supabase
        .from("paper_production_plan")
        .insert({
          pi_number: requirement.pi_number,
          paper_code: paper_code,
          board_specs: {
            pi_item_id: requirement.pi_item_id,
            party_name: requirement.party_name,
            board_category: requirement.board_category,
            thickness: requirement.thickness,
            size: requirement.size,
            finish: requirement.finish,
            paper1_code: requirement.paper1_code,
            paper2_code: requirement.paper2_code,
          },
          sheets_requested: requirement.sheets_needed,
          priority_index: maxPriority + 1,
          status: "planned",
        });

      if (insertError) throw insertError;

      await fetchData();
    } catch (error) {
      console.error("Error adding to plan:", error);
      Alert.alert("Error", "Failed to add to planning queue");
      await fetchData(); // Revert optimistic update
    }
  };

  const handleAddEntireOrder = async (order: any) => {
    Alert.alert(
      "Add Entire Order",
      `Add all ${order.papers.length} paper types for ${order.pi_number}?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Add All",
          onPress: async () => {
            // Collect all requirements from the order
            const allRequirements = order.papers.flatMap((paper: any) =>
              paper.requirements.map((req: Requirement) => ({
                paper_code: paper.paper_code,
                requirement: req,
              }))
            );

            // Optimistic update
            LayoutAnimation.configureNext(
              LayoutAnimation.Presets.easeInEaseOut
            );
            setPaperGroups((prev) =>
              prev.map((group) => {
                const groupReqs = allRequirements.filter(
                  (item: any) => item.paper_code === group.paper_code
                );
                if (groupReqs.length === 0) return group;

                return {
                  ...group,
                  requirements: group.requirements.map((r) => {
                    const match = groupReqs.find(
                      (gr: any) => gr.requirement.id === r.id
                    );
                    return match ? { ...r, isPlanned: true } : r;
                  }),
                };
              })
            );

            // Background sync
            try {
              const { data: maxData, error: maxError } = await supabase
                .from("paper_production_plan")
                .select("priority_index")
                .order("priority_index", { ascending: false })
                .limit(1);

              if (maxError) throw maxError;

              let maxPriority = maxData?.[0]?.priority_index || 0;

              // Insert all requirements
              const inserts = allRequirements.map(
                (item: any, index: number) => ({
                  pi_number: item.requirement.pi_number,
                  paper_code: item.paper_code,
                  board_specs: {
                    pi_item_id: item.requirement.pi_item_id,
                    party_name: item.requirement.party_name,
                    board_category: item.requirement.board_category,
                    thickness: item.requirement.thickness,
                    size: item.requirement.size,
                    finish: item.requirement.finish,
                    paper1_code: item.requirement.paper1_code,
                    paper2_code: item.requirement.paper2_code,
                  },
                  sheets_requested: item.requirement.sheets_needed,
                  priority_index: maxPriority + index + 1,
                  status: "planned",
                })
              );

              const { error: insertError } = await supabase
                .from("paper_production_plan")
                .insert(inserts);

              if (insertError) throw insertError;

              Alert.alert("Success", `Added ${inserts.length} items to queue`);
              await fetchData();
            } catch (error) {
              console.error("Error adding entire order:", error);
              Alert.alert("Error", "Failed to add entire order");
              await fetchData(); // Revert optimistic update
            }
          },
        },
      ]
    );
  };

  const handleRemoveEntireOrder = async (order: any) => {
    // Collect all requirements from the order that have db_id (are planned)
    const allRequirements = order.papers.flatMap((paper: any) =>
      paper.requirements
        .filter((req: Requirement) => req.db_id)
        .map((req: Requirement) => ({
          db_id: req.db_id!,
          paper_code: paper.paper_code,
          requirement: req,
        }))
    );

    if (allRequirements.length === 0) {
      Alert.alert("Nothing to Remove", "No planned items found for this order");
      return;
    }

    Alert.alert(
      "Remove Entire Order",
      `Remove all ${allRequirements.length} items for ${order.pi_number} from planning?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove All",
          style: "destructive",
          onPress: async () => {
            // Optimistic update
            LayoutAnimation.configureNext(
              LayoutAnimation.Presets.easeInEaseOut
            );
            setPaperGroups((prev) =>
              prev.map((group) => {
                const groupReqs = allRequirements.filter(
                  (item: any) => item.paper_code === group.paper_code
                );
                if (groupReqs.length === 0) return group;

                return {
                  ...group,
                  requirements: group.requirements.map((r) => {
                    const match = groupReqs.find(
                      (gr: any) => gr.requirement.id === r.id
                    );
                    return match
                      ? {
                          ...r,
                          isPlanned: false,
                          sheets_needed: r.original_sheets,
                        }
                      : r;
                  }),
                };
              })
            );

            // Background sync
            try {
              const deletePromises = allRequirements.map((item: any) =>
                supabase
                  .from("paper_production_plan")
                  .delete()
                  .eq("id", item.db_id)
              );

              await Promise.all(deletePromises);

              Alert.alert(
                "Success",
                `Removed ${allRequirements.length} items from queue`
              );
              await fetchData();
            } catch (error) {
              console.error("Error removing entire order:", error);
              Alert.alert("Error", "Failed to remove entire order");
              await fetchData(); // Revert optimistic update
            }
          },
        },
      ]
    );
  };

  const handleRemoveFromPlan = async (
    db_id: string,
    paper_code: string,
    requirement: Requirement
  ) => {
    Alert.alert(
      "Remove from Queue",
      "Are you sure you want to remove this item from the planning queue?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: async () => {
            // Optimistic update
            LayoutAnimation.configureNext(
              LayoutAnimation.Presets.easeInEaseOut
            );
            setPaperGroups((prev) =>
              prev.map((group) => {
                if (group.paper_code !== paper_code) return group;
                return {
                  ...group,
                  requirements: group.requirements.map((r) =>
                    r.id === requirement.id
                      ? {
                          ...r,
                          isPlanned: false,
                          sheets_needed: r.original_sheets,
                        }
                      : r
                  ),
                };
              })
            );

            try {
              const { error } = await supabase
                .from("paper_production_plan")
                .delete()
                .eq("id", db_id);

              if (error) throw error;

              await fetchData();
            } catch (error) {
              console.error("Error removing from plan:", error);
              Alert.alert("Error", "Failed to remove from queue");
              await fetchData(); // Revert optimistic update
            }
          },
        },
      ]
    );
  };

  const handleReorderPlanned = async (
    paper_code: string,
    newRequirements: Requirement[]
  ) => {
    // Optimistic update
    setPaperGroups((prev) =>
      prev.map((group) => {
        if (group.paper_code !== paper_code) return group;
        return { ...group, requirements: newRequirements };
      })
    );

    // Background sync
    try {
      const updates = newRequirements
        .filter((r) => r.isPlanned && r.db_id)
        .map((r, index) => ({
          id: r.db_id,
          priority_index: index,
        }));

      await Promise.all(
        updates.map((upd) =>
          supabase
            .from("paper_production_plan")
            .update({ priority_index: upd.priority_index })
            .eq("id", upd.id)
        )
      );
    } catch (error) {
      console.error("Error reordering:", error);
      await fetchData(); // Revert on error
    }
  };

  const handleReorderOrders = async (newOrders: typeof plannedByOrder) => {
    // Background sync - update priority_index for all requirements in each order
    try {
      const updates: { id: string; priority_index: number }[] = [];

      newOrders.forEach((order, orderIndex) => {
        order.papers.forEach((paper) => {
          paper.requirements.forEach((req) => {
            if (req.db_id) {
              updates.push({
                id: req.db_id,
                priority_index: orderIndex,
              });
            }
          });
        });
      });

      await Promise.all(
        updates.map((upd) =>
          supabase
            .from("paper_production_plan")
            .update({ priority_index: upd.priority_index })
            .eq("id", upd.id)
        )
      );

      await fetchData();
    } catch (error) {
      console.error("Error reordering orders:", error);
      await fetchData(); // Revert on error
    }
  };

  const updateSheetQty = async (
    paper_code: string,
    db_id: string,
    reqId: string,
    val: string
  ) => {
    const qty = parseInt(val) || 0;

    // Optimistic update
    setPaperGroups((prev) =>
      prev.map((group) => {
        if (group.paper_code !== paper_code) return group;
        return {
          ...group,
          requirements: group.requirements.map((r) =>
            r.id === reqId
              ? { ...r, sheets_needed: qty, isCustomized: true }
              : r
          ),
        };
      })
    );

    // Background sync
    try {
      await supabase
        .from("paper_production_plan")
        .update({ sheets_requested: qty })
        .eq("id", db_id);
    } catch (error) {
      console.error("Update failed:", error);
    }
  };

  // Compute planned and available pools
  const { plannedGroups, availableGroups, plannedByOrder, availableByOrder } =
    useMemo(() => {
      const query = poolSearch.toLowerCase().trim();

      // GROUP BY PAPER - Planned
      const planned = paperGroups
        .map((group) => {
          const plannedReqs = group.requirements.filter((r) => r.isPlanned);
          return {
            ...group,
            requirements: plannedReqs.sort(
              (a, b) => (a.priority_index || 0) - (b.priority_index || 0)
            ),
            total_sheets_needed: plannedReqs.reduce(
              (sum, r) => sum + r.sheets_needed,
              0
            ),
          };
        })
        .filter((g) => g.requirements.length > 0);

      // GROUP BY PAPER - Available
      const available = paperGroups
        .map((group) => {
          const paperMatch = group.paper_code.toLowerCase().includes(query);
          const availableReqs = group.requirements.filter((r) => {
            if (r.isPlanned) return false;
            if (!query) return true;
            return (
              paperMatch ||
              r.pi_number.toLowerCase().includes(query) ||
              r.party_name.toLowerCase().includes(query)
            );
          });
          return {
            ...group,
            requirements: availableReqs,
            total_sheets_needed: availableReqs.reduce(
              (sum, r) => sum + r.sheets_needed,
              0
            ),
          };
        })
        .filter((g) => g.requirements.length > 0);

      // GROUP BY ORDER - Planned
      const plannedOrderMap = new Map<
        string,
        {
          pi_number: string;
          party_name: string;
          priority_index: number;
          papers: Array<{
            paper_code: string;
            paper_name: string;
            ac_room_stock: number;
            requirements: Requirement[];
            total_sheets: number;
          }>;
        }
      >();

      paperGroups.forEach((group) => {
        group.requirements
          .filter((r) => r.isPlanned)
          .forEach((req) => {
            if (!plannedOrderMap.has(req.pi_number)) {
              plannedOrderMap.set(req.pi_number, {
                pi_number: req.pi_number,
                party_name: req.party_name,
                priority_index: req.priority_index ?? 999,
                papers: [],
              });
            }

            const order = plannedOrderMap.get(req.pi_number)!;
            // Update priority_index to minimum (highest priority) among requirements
            if (
              req.priority_index !== undefined &&
              req.priority_index < order.priority_index
            ) {
              order.priority_index = req.priority_index;
            }

            let paper = order.papers.find(
              (p) => p.paper_code === group.paper_code
            );

            if (!paper) {
              paper = {
                paper_code: group.paper_code,
                paper_name: group.paper_name,
                ac_room_stock: group.ac_room_stock,
                requirements: [],
                total_sheets: 0,
              };
              order.papers.push(paper);
            }

            paper.requirements.push(req);
            paper.total_sheets += req.sheets_needed;
          });
      });

      // Sort orders by priority_index
      const plannedOrders = Array.from(plannedOrderMap.values()).sort(
        (a, b) => a.priority_index - b.priority_index
      );

      // GROUP BY ORDER - Available
      const availableOrderMap = new Map<
        string,
        {
          pi_number: string;
          party_name: string;
          papers: Array<{
            paper_code: string;
            paper_name: string;
            ac_room_stock: number;
            requirements: Requirement[];
            total_sheets: number;
          }>;
        }
      >();

      paperGroups.forEach((group) => {
        group.requirements
          .filter((r) => {
            if (r.isPlanned) return false;
            if (!query) return true;
            const paperMatch = group.paper_code.toLowerCase().includes(query);
            return (
              paperMatch ||
              r.pi_number.toLowerCase().includes(query) ||
              r.party_name.toLowerCase().includes(query)
            );
          })
          .forEach((req) => {
            if (!availableOrderMap.has(req.pi_number)) {
              availableOrderMap.set(req.pi_number, {
                pi_number: req.pi_number,
                party_name: req.party_name,
                papers: [],
              });
            }

            const order = availableOrderMap.get(req.pi_number)!;
            let paper = order.papers.find(
              (p) => p.paper_code === group.paper_code
            );

            if (!paper) {
              paper = {
                paper_code: group.paper_code,
                paper_name: group.paper_name,
                ac_room_stock: group.ac_room_stock,
                requirements: [],
                total_sheets: 0,
              };
              order.papers.push(paper);
            }

            paper.requirements.push(req);
            paper.total_sheets += req.sheets_needed;
          });
      });

      const availableOrders = Array.from(availableOrderMap.values());

      return {
        plannedGroups: planned,
        availableGroups: available,
        plannedByOrder: plannedOrders,
        availableByOrder: availableOrders,
      };
    }, [paperGroups, poolSearch]);

  if (loading && !refreshing) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#0F172A" />
        <Text style={styles.loadingText}>Loading planning data...</Text>
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <View style={styles.container}>
        <ScrollView
          style={styles.scrollView}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
          }
        >
          {/* Recently Completed Section */}
          <View style={[styles.section, styles.completedSection]}>
            <View style={styles.sectionHeader}>
              <View>
                <Text style={[styles.sectionLabel, { color: "#10B981" }]}>
                  RECENTLY COMPLETED
                </Text>
                <Text style={styles.sectionSubtext}>
                  Papers finished by impregnation team
                </Text>
              </View>
              <View style={styles.completedCountBadge}>
                <Text style={styles.completedCountText}>
                  {completedItems.length}
                </Text>
              </View>
            </View>

            {completedItems.length === 0 ? (
              <View style={styles.emptyState}>
                <Ionicons name="checkmark-done" size={48} color="#CBD5E1" />
                <Text style={styles.emptyStateText}>
                  No completed items yet
                </Text>
              </View>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.completedList}
              >
                {completedItems.map((item) => (
                  <View key={item.id} style={styles.completedCard}>
                    <View style={styles.completedHeader}>
                      <View style={styles.completedCheckBadge}>
                        <Ionicons
                          name="checkmark-circle"
                          size={16}
                          color="#10B981"
                        />
                      </View>
                      <Text style={styles.completedPiNumber}>
                        {item.pi_number}
                      </Text>
                    </View>

                    <Text style={styles.completedParty} numberOfLines={1}>
                      {item.party_name}
                    </Text>

                    <View style={styles.completedPaperRow}>
                      <Ionicons name="document" size={12} color="#64748B" />
                      <Text style={styles.completedPaperCode}>
                        {item.paper_code}
                      </Text>
                    </View>

                    <View style={styles.completedSpecs}>
                      <Text style={styles.completedSpecText}>
                        {item.board_specs.board_category}{" "}
                        {item.board_specs.thickness}mm
                      </Text>
                      <Text style={styles.completedSpecText}>
                        {item.board_specs.size}
                      </Text>
                    </View>

                    <View style={styles.completedFooter}>
                      <View style={styles.completedQtyRow}>
                        <Text style={styles.completedQtyLabel}>Requested:</Text>
                        <Text style={styles.completedQtyValue}>
                          {item.sheets_requested.toLocaleString()}
                        </Text>
                      </View>
                      {item.actual_sheets_cut && (
                        <View style={styles.completedQtyRow}>
                          <Text style={styles.completedQtyLabel}>Cut:</Text>
                          <Text
                            style={[
                              styles.completedQtyValue,
                              { color: "#10B981" },
                            ]}
                          >
                            {item.actual_sheets_cut.toLocaleString()}
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>
                ))}
              </ScrollView>
            )}
          </View>

          {/* Planned Queue Section */}
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <View>
                <Text style={[styles.sectionLabel, { color: "#10B981" }]}>
                  PAPERS IN PLANNING
                </Text>
                <Text style={styles.sectionSubtext}>
                  Instructions for the paper dryer
                </Text>
              </View>
              <View style={styles.totalBadge}>
                <Text style={styles.totalBadgeLabel}>TOTAL SHEETS</Text>
                <Text style={styles.totalBadgeValue}>
                  {plannedGroups
                    .reduce((sum, g) => sum + g.total_sheets_needed, 0)
                    .toLocaleString()}
                </Text>
              </View>
            </View>

            {/* View Mode Toggle */}
            <View style={styles.toggleContainer}>
              <TouchableOpacity
                style={[
                  styles.toggleButton,
                  plannedViewMode === "by-paper" && styles.toggleButtonActive,
                ]}
                onPress={() => setPlannedViewMode("by-paper")}
              >
                <Ionicons
                  name="layers"
                  size={16}
                  color={plannedViewMode === "by-paper" ? "#fff" : "#64748B"}
                />
                <Text
                  style={[
                    styles.toggleText,
                    plannedViewMode === "by-paper" && styles.toggleTextActive,
                  ]}
                >
                  By Paper
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.toggleButton,
                  plannedViewMode === "by-order" && styles.toggleButtonActive,
                ]}
                onPress={() => setPlannedViewMode("by-order")}
              >
                <Ionicons
                  name="document-text"
                  size={16}
                  color={plannedViewMode === "by-order" ? "#fff" : "#64748B"}
                />
                <Text
                  style={[
                    styles.toggleText,
                    plannedViewMode === "by-order" && styles.toggleTextActive,
                  ]}
                >
                  By Order
                </Text>
              </TouchableOpacity>
            </View>

            {/* Render based on view mode */}
            {plannedViewMode === "by-paper" ? (
              plannedGroups.length === 0 ? (
                <View style={styles.emptyState}>
                  <Ionicons
                    name="clipboard-outline"
                    size={48}
                    color="#CBD5E1"
                  />
                  <Text style={styles.emptyStateText}>
                    No orders planned yet
                  </Text>
                </View>
              ) : (
                plannedGroups.map((group, groupIndex) => (
                  <PaperGroupCard
                    key={group.paper_code}
                    group={group}
                    groupIndex={groupIndex}
                    type="planned"
                    onRemove={handleRemoveFromPlan}
                    onReorder={handleReorderPlanned}
                    onUpdateQty={updateSheetQty}
                  />
                ))
              )
            ) : plannedByOrder.length === 0 ? (
              <View style={styles.emptyState}>
                <Ionicons name="clipboard-outline" size={48} color="#CBD5E1" />
                <Text style={styles.emptyStateText}>No orders planned yet</Text>
              </View>
            ) : (
              <DraggableFlatList
                data={plannedByOrder}
                onDragEnd={({ data }) => handleReorderOrders(data)}
                keyExtractor={(item) => item.pi_number}
                scrollEnabled={false}
                renderItem={({
                  item: order,
                  drag,
                  isActive,
                }: RenderItemParams<(typeof plannedByOrder)[0]>) => (
                  <ScaleDecorator>
                    <OrderGroupCard
                      order={order}
                      type="planned"
                      onRemove={handleRemoveFromPlan}
                      onUpdateQty={updateSheetQty}
                      onRemoveEntireOrder={handleRemoveEntireOrder}
                      onDrag={drag}
                      isActive={isActive}
                    />
                  </ScaleDecorator>
                )}
              />
            )}
          </View>

          {/* Available Pool Section */}
          <View style={[styles.section, styles.availableSection]}>
            <View style={styles.sectionHeader}>
              <View style={{ flex: 1 }}>
                <View style={styles.row}>
                  <Text style={styles.sectionLabel}>
                    PAPERS IN PRODUCTION ORDERS
                  </Text>
                  <View style={styles.countBadge}>
                    <Text style={styles.countBadgeText}>
                      {availableViewMode === "by-paper"
                        ? availableGroups.length
                        : availableByOrder.length}
                    </Text>
                  </View>
                </View>
                <Text style={styles.sectionSubtext}>
                  Select an order for paper dryer
                </Text>
              </View>
              <View style={styles.searchBox}>
                <Ionicons name="search" size={14} color="#94A3B8" />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Search..."
                  value={poolSearch}
                  onChangeText={setPoolSearch}
                  placeholderTextColor="#94A3B8"
                />
              </View>
            </View>

            {/* View Mode Toggle */}
            <View style={styles.toggleContainer}>
              <TouchableOpacity
                style={[
                  styles.toggleButton,
                  availableViewMode === "by-paper" && styles.toggleButtonActive,
                ]}
                onPress={() => setAvailableViewMode("by-paper")}
              >
                <Ionicons
                  name="layers"
                  size={16}
                  color={availableViewMode === "by-paper" ? "#fff" : "#64748B"}
                />
                <Text
                  style={[
                    styles.toggleText,
                    availableViewMode === "by-paper" && styles.toggleTextActive,
                  ]}
                >
                  By Paper
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.toggleButton,
                  availableViewMode === "by-order" && styles.toggleButtonActive,
                ]}
                onPress={() => setAvailableViewMode("by-order")}
              >
                <Ionicons
                  name="document-text"
                  size={16}
                  color={availableViewMode === "by-order" ? "#fff" : "#64748B"}
                />
                <Text
                  style={[
                    styles.toggleText,
                    availableViewMode === "by-order" && styles.toggleTextActive,
                  ]}
                >
                  By Order
                </Text>
              </TouchableOpacity>
            </View>

            {/* Render based on view mode */}
            {availableViewMode === "by-paper" ? (
              availableGroups.length === 0 ? (
                <View style={styles.emptyState}>
                  <Ionicons name="checkmark-circle" size={48} color="#10B981" />
                  <Text style={styles.emptyStateText}>
                    {poolSearch
                      ? "No results found"
                      : "All orders are planned!"}
                  </Text>
                </View>
              ) : (
                availableGroups.map((group) => (
                  <PaperGroupCard
                    key={group.paper_code}
                    group={group}
                    type="available"
                    onAdd={handleAddToPlan}
                  />
                ))
              )
            ) : availableByOrder.length === 0 ? (
              <View style={styles.emptyState}>
                <Ionicons name="checkmark-circle" size={48} color="#10B981" />
                <Text style={styles.emptyStateText}>
                  {poolSearch ? "No results found" : "All orders are planned!"}
                </Text>
              </View>
            ) : (
              availableByOrder.map((order) => (
                <OrderGroupCard
                  key={order.pi_number}
                  order={order}
                  type="available"
                  onAdd={handleAddToPlan}
                  onAddEntireOrder={handleAddEntireOrder}
                />
              ))
            )}
          </View>
        </ScrollView>

        {/* Confirmation Modal */}
        <Modal visible={confirmModalVisible} transparent animationType="fade">
          <View style={styles.modalOverlay}>
            <View style={styles.confirmBox}>
              <View style={styles.confirmIcon}>
                <Ionicons name="clipboard-outline" size={32} color="#3B82F6" />
              </View>
              <Text style={styles.confirmTitle}>Add to Planning Queue?</Text>
              <Text style={styles.confirmMessage}>
                {selectedForPlanning?.requirement.pi_number} •{" "}
                {selectedForPlanning?.paper_code}
                {"\n"}
                {selectedForPlanning?.requirement.sheets_needed.toLocaleString()}{" "}
                sheets
              </Text>
              <View style={styles.confirmActions}>
                <TouchableOpacity
                  style={styles.confirmCancelBtn}
                  onPress={() => {
                    setConfirmModalVisible(false);
                    setSelectedForPlanning(null);
                  }}
                >
                  <Text style={styles.confirmCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.confirmConfirmBtn}
                  onPress={confirmAddToPlan}
                >
                  <Text style={styles.confirmConfirmText}>Add to Queue</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      </View>
    </GestureHandlerRootView>
  );
}

// Paper Group Card Component
interface PaperGroupCardProps {
  group: PaperGroup;
  groupIndex?: number;
  type: "planned" | "available";
  onAdd?: (paper_code: string, req: Requirement) => void;
  onRemove?: (db_id: string, paper_code: string, req: Requirement) => void;
  onReorder?: (paper_code: string, newReqs: Requirement[]) => void;
  onUpdateQty?: (
    paper_code: string,
    db_id: string,
    reqId: string,
    val: string
  ) => void;
}

function PaperGroupCard({
  group,
  groupIndex,
  type,
  onAdd,
  onRemove,
  onReorder,
  onUpdateQty,
}: PaperGroupCardProps) {
  const shortage = group.ac_room_stock < group.total_sheets_needed;

  if (type === "planned") {
    return (
      <View style={[styles.card, styles.plannedCard]}>
        <View style={styles.cardHeader}>
          <View style={styles.priorityBadge}>
            <Text style={styles.priorityText}>{(groupIndex || 0) + 1}</Text>
          </View>
          <View style={styles.paperHeaderInfo}>
            <View style={styles.paperHeaderRow}>
              <Text style={styles.paperCode}>{group.paper_code}</Text>
              {shortage && (
                <Ionicons name="warning" size={14} color="#EF4444" />
              )}
            </View>
            <Text style={styles.paperName} numberOfLines={1}>
              {group.paper_name}
            </Text>
          </View>
          <View style={styles.stockInfo}>
            <Text style={styles.stockLabel}>AC Stock</Text>
            <Text style={[styles.stockValue, shortage && { color: "#EF4444" }]}>
              {group.ac_room_stock.toLocaleString()}
            </Text>
          </View>
        </View>

        <DraggableFlatList
          data={group.requirements}
          onDragEnd={({ data }) => onReorder?.(group.paper_code, data)}
          keyExtractor={(item) => item.id}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.requirementsList}
          renderItem={({
            item,
            drag,
            isActive,
          }: RenderItemParams<Requirement>) => (
            <ScaleDecorator>
              <TouchableOpacity
                onLongPress={drag}
                disabled={isActive}
                style={[styles.reqChip, isActive && styles.reqChipDragging]}
              >
                <View style={styles.reqChipHeader}>
                  <Text style={styles.reqPiNumber} numberOfLines={1}>
                    {item.pi_number}
                  </Text>
                  <View style={styles.finishBadge}>
                    <Text style={styles.finishBadgeText}>
                      {item.finish.toUpperCase()}
                    </Text>
                  </View>
                </View>

                <Text style={styles.reqParty} numberOfLines={1}>
                  {item.party_name}
                </Text>
                <Text style={styles.reqSpecs}>
                  {item.thickness}mm • {item.size}
                </Text>

                <View style={styles.reqFooter}>
                  <TextInput
                    style={[
                      styles.qtyInput,
                      item.isCustomized && styles.qtyInputCustom,
                    ]}
                    keyboardType="numeric"
                    value={item.sheets_needed.toString()}
                    onChangeText={(val) =>
                      onUpdateQty?.(group.paper_code, item.db_id!, item.id, val)
                    }
                    selectTextOnFocus
                  />
                  <TouchableOpacity
                    style={styles.removeBtn}
                    onPress={() =>
                      onRemove?.(item.db_id!, group.paper_code, item)
                    }
                  >
                    <Ionicons name="trash-outline" size={16} color="#EF4444" />
                  </TouchableOpacity>
                </View>

                <View style={styles.dragIndicator}>
                  <Ionicons name="reorder-two" size={16} color="#CBD5E1" />
                </View>
              </TouchableOpacity>
            </ScaleDecorator>
          )}
        />
      </View>
    );
  }

  // Available card
  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <View style={styles.paperHeaderInfo}>
          <View style={styles.paperHeaderRow}>
            <Text style={styles.paperCode}>{group.paper_code}</Text>
          </View>
          <Text style={styles.paperName} numberOfLines={1}>
            {group.paper_name}
          </Text>
        </View>
        <View style={styles.totalBadgeSmall}>
          <Text style={styles.totalBadgeSmallText}>
            {group.total_sheets_needed.toLocaleString()} sheets
          </Text>
        </View>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.requirementsList}
      >
        {group.requirements.map((req) => (
          <TouchableOpacity
            key={req.id}
            style={styles.reqChip}
            onPress={() => onAdd?.(group.paper_code, req)}
          >
            <View style={styles.reqChipHeader}>
              <Text style={styles.reqPiNumber} numberOfLines={1}>
                {req.pi_number}
              </Text>
              <View style={styles.finishBadge}>
                <Text style={styles.finishBadgeText}>
                  {req.finish.toUpperCase()}
                </Text>
              </View>
            </View>

            <Text style={styles.reqParty} numberOfLines={1}>
              {req.party_name}
            </Text>
            <Text style={styles.reqSpecs}>
              {req.thickness}mm • {req.size}
            </Text>

            <View style={styles.reqFooterAvailable}>
              <Text style={styles.availableSheets}>
                {req.sheets_needed.toLocaleString()}
              </Text>
              <Ionicons name="add-circle" size={20} color="#3B82F6" />
            </View>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

// Order Group Card Component (for By Order view)
interface OrderGroupCardProps {
  order: {
    pi_number: string;
    party_name: string;
    priority_index?: number;
    papers: Array<{
      paper_code: string;
      paper_name: string;
      ac_room_stock: number;
      requirements: Requirement[];
      total_sheets: number;
    }>;
  };
  type: "planned" | "available";
  onAdd?: (paper_code: string, req: Requirement) => void;
  onRemove?: (db_id: string, paper_code: string, req: Requirement) => void;
  onUpdateQty?: (
    paper_code: string,
    db_id: string,
    reqId: string,
    val: string
  ) => void;
  onAddEntireOrder?: (order: any) => void;
  onRemoveEntireOrder?: (order: any) => void;
  onDrag?: () => void;
  isActive?: boolean;
}

function OrderGroupCard({
  order,
  type,
  onAdd,
  onRemove,
  onUpdateQty,
  onAddEntireOrder,
  onRemoveEntireOrder,
  onDrag,
  isActive,
}: OrderGroupCardProps) {
  // Flatten all requirements across papers
  const allRequirements = order.papers.flatMap((paper) =>
    paper.requirements.map((req) => ({
      ...req,
      paper_code: paper.paper_code,
      paper_name: paper.paper_name,
      ac_room_stock: paper.ac_room_stock,
    }))
  );

  return (
    <View
      style={[
        styles.card,
        type === "planned" && styles.plannedCard,
        isActive && styles.orderCardDragging,
      ]}
    >
      {/* Compact Order Header */}
      <View style={styles.orderCardHeaderCompact}>
        {type === "planned" && onDrag && (
          <TouchableOpacity onLongPress={onDrag} style={styles.orderDragHandle}>
            <Ionicons name="reorder-three" size={20} color="#94A3B8" />
          </TouchableOpacity>
        )}
        <View style={styles.orderHeaderInfoCompact}>
          <Text style={styles.orderNumberCompact}>{order.pi_number}</Text>
          <Text style={styles.orderPartyCompact} numberOfLines={1}>
            {order.party_name}
          </Text>
        </View>
        <View style={styles.orderActionsCompact}>
          <View style={styles.orderTotalBadgeCompact}>
            <Text style={styles.orderTotalTextCompact}>
              {order.papers
                .reduce((sum, p) => sum + p.total_sheets, 0)
                .toLocaleString()}
            </Text>
            <Text style={styles.orderTotalLabelCompact}>sheets</Text>
          </View>
          {type === "available" && onAddEntireOrder && (
            <TouchableOpacity
              style={styles.addAllButton}
              onPress={() => onAddEntireOrder(order)}
            >
              <Ionicons name="add-circle" size={20} color="#fff" />
              <Text style={styles.addAllButtonText}>Add All</Text>
            </TouchableOpacity>
          )}
          {type === "planned" && onRemoveEntireOrder && (
            <TouchableOpacity
              style={styles.removeAllButton}
              onPress={() => onRemoveEntireOrder(order)}
            >
              <Ionicons name="close-circle" size={20} color="#fff" />
              <Text style={styles.removeAllButtonText}>Remove All</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Horizontal Scrolling Cards */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.orderRequirementsList}
      >
        {allRequirements.map((req: any) => (
          <View
            key={req.id}
            style={[
              styles.orderReqCard,
              type === "planned" && styles.orderReqCardPlanned,
            ]}
          >
            {/* Paper Code - now prominent */}
            <View style={styles.orderReqHeader}>
              <Text style={styles.orderReqPaperCodeMain}>{req.paper_code}</Text>
              <View style={styles.orderReqCategoryBadge}>
                <Text style={styles.orderReqCategoryText}>
                  {req.board_category}
                </Text>
              </View>
            </View>

            {/* Specs */}
            <View style={styles.orderReqContent}>
              <View style={styles.orderReqRow}>
                <Text style={styles.orderReqDetail}>
                  {req.thickness}mm • {req.size}
                </Text>
                <View style={styles.orderReqFinishBadge}>
                  <Text style={styles.orderReqFinishText}>
                    {req.finish.toUpperCase()}
                  </Text>
                </View>
              </View>
              {/* AC Room Stock */}
              <View style={styles.orderReqStockRow}>
                <Text style={styles.orderReqStockLabel}>AC Stock:</Text>
                <Text
                  style={[
                    styles.orderReqStockValue,
                    req.ac_room_stock < req.sheets_needed && {
                      color: "#EF4444",
                    },
                  ]}
                >
                  {req.ac_room_stock.toLocaleString()}
                </Text>
              </View>
            </View>

            {/* Footer Actions */}
            {type === "planned" ? (
              <View style={styles.orderReqFooterPlanned}>
                <TextInput
                  style={[
                    styles.orderReqQtyInput,
                    req.isCustomized && styles.qtyInputCustom,
                  ]}
                  keyboardType="numeric"
                  value={req.sheets_needed.toString()}
                  onChangeText={(val) =>
                    onUpdateQty?.(req.paper_code, req.db_id!, req.id, val)
                  }
                  selectTextOnFocus
                />
                <TouchableOpacity
                  style={styles.orderReqRemoveBtn}
                  onPress={() => onRemove?.(req.db_id!, req.paper_code, req)}
                >
                  <Ionicons name="trash-outline" size={14} color="#EF4444" />
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                style={styles.orderReqFooterAvailable}
                onPress={() => onAdd?.(req.paper_code, req)}
              >
                <Text style={styles.orderReqSheets}>
                  {req.sheets_needed.toLocaleString()}
                </Text>
                <Ionicons name="add-circle" size={18} color="#3B82F6" />
              </TouchableOpacity>
            )}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F8FAFC",
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
  },
  loadingText: {
    marginTop: 16,
    fontSize: 14,
    color: "#64748B",
    fontWeight: "600",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#fff",
    paddingHorizontal: 16,
    paddingTop: 50,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  backButton: {
    marginRight: 12,
    padding: 4,
  },
  headerContent: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: "800",
    color: "#0F172A",
    letterSpacing: -0.5,
  },
  headerSubtitle: {
    fontSize: 11,
    color: "#64748B",
    marginTop: 1,
    fontWeight: "500",
  },
  scrollView: {
    flex: 1,
  },
  section: {
    padding: 12,
  },
  availableSection: {
    borderTopWidth: 8,
    borderTopColor: "#F1F5F9",
  },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: "800",
    color: "#64748B",
    letterSpacing: 1,
  },
  sectionSubtext: {
    fontSize: 10,
    color: "#94A3B8",
    fontWeight: "500",
    marginTop: 2,
  },
  toggleContainer: {
    flexDirection: "row",
    backgroundColor: "#fff",
    borderRadius: 12,
    padding: 4,
    gap: 4,
    marginBottom: 12,
  },
  toggleButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 10,
    gap: 8,
  },
  toggleButtonActive: {
    backgroundColor: "#0F172A",
  },
  toggleText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#64748B",
  },
  toggleTextActive: {
    color: "#fff",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
  },
  countBadge: {
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    marginLeft: 8,
  },
  countBadgeText: {
    fontSize: 10,
    fontWeight: "800",
    color: "#64748B",
  },
  totalBadge: {
    backgroundColor: "#0F172A",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    alignItems: "center",
  },
  totalBadgeLabel: {
    fontSize: 8,
    fontWeight: "800",
    color: "#94A3B8",
    letterSpacing: 0.5,
  },
  totalBadgeValue: {
    fontSize: 16,
    fontWeight: "900",
    color: "#fff",
    marginTop: 2,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 10,
    width: 150,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  searchInput: {
    flex: 1,
    marginLeft: 8,
    fontSize: 13,
    color: "#1E293B",
    fontWeight: "500",
    padding: 0,
  },
  emptyState: {
    padding: 40,
    alignItems: "center",
    backgroundColor: "#fff",
    borderRadius: 20,
    borderWidth: 2,
    borderColor: "#E2E8F0",
    borderStyle: "dashed",
  },
  emptyStateText: {
    marginTop: 12,
    fontSize: 14,
    fontWeight: "600",
    color: "#64748B",
  },
  card: {
    backgroundColor: "#fff",
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  plannedCard: {
    borderLeftWidth: 4,
    borderLeftColor: "#10B981",
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
    gap: 12,
  },
  priorityBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: "#0F172A",
    justifyContent: "center",
    alignItems: "center",
  },
  priorityText: {
    fontSize: 18,
    fontWeight: "800",
    color: "#fff",
  },
  paperHeaderInfo: {
    flex: 1,
  },
  paperHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  paperCode: {
    fontSize: 16,
    fontWeight: "800",
    color: "#0F172A",
  },
  paperName: {
    fontSize: 11,
    color: "#64748B",
    fontWeight: "500",
    marginTop: 2,
  },
  stockInfo: {
    alignItems: "flex-end",
  },
  stockLabel: {
    fontSize: 9,
    fontWeight: "800",
    color: "#94A3B8",
    letterSpacing: 0.5,
  },
  stockValue: {
    fontSize: 16,
    fontWeight: "800",
    color: "#0F172A",
    marginTop: 2,
  },
  totalBadgeSmall: {
    backgroundColor: "#DBEAFE",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  totalBadgeSmallText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#1E40AF",
  },
  requirementsList: {
    paddingVertical: 4,
    gap: 12,
  },
  reqChip: {
    width: 180,
    backgroundColor: "#F8FAFC",
    borderRadius: 14,
    padding: 12,
    borderWidth: 1.5,
    borderColor: "#E2E8F0",
  },
  reqChipDragging: {
    opacity: 0.8,
    transform: [{ scale: 1.05 }],
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 8,
  },
  reqChipHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  reqPiNumber: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0F172A",
    flex: 1,
  },
  finishBadge: {
    backgroundColor: "#3B82F6",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  finishBadgeText: {
    fontSize: 8,
    fontWeight: "800",
    color: "#fff",
  },
  reqParty: {
    fontSize: 11,
    fontWeight: "600",
    color: "#6366F1",
    marginBottom: 4,
  },
  reqSpecs: {
    fontSize: 10,
    color: "#94A3B8",
    fontWeight: "500",
    marginBottom: 12,
  },
  reqFooter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    paddingTop: 8,
  },
  qtyInput: {
    flex: 1,
    height: 32,
    backgroundColor: "#fff",
    borderWidth: 1.5,
    borderColor: "#CBD5E1",
    borderRadius: 8,
    textAlign: "center",
    fontSize: 14,
    fontWeight: "700",
    color: "#0F172A",
    padding: 0,
  },
  qtyInputCustom: {
    borderColor: "#6366F1",
    backgroundColor: "#EEF2FF",
  },
  removeBtn: {
    padding: 4,
  },
  dragIndicator: {
    alignItems: "center",
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
  },
  reqFooterAvailable: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    paddingTop: 8,
  },
  availableSheets: {
    fontSize: 14,
    fontWeight: "800",
    color: "#3B82F6",
  },
  // Compact Order Card Styles
  orderCardHeaderCompact: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
    marginBottom: 10,
  },
  orderHeaderInfoCompact: {
    flex: 1,
  },
  orderNumberCompact: {
    fontSize: 15,
    fontWeight: "800",
    color: "#0F172A",
  },
  orderPartyCompact: {
    fontSize: 11,
    color: "#64748B",
    fontWeight: "500",
    marginTop: 1,
  },
  orderActionsCompact: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  orderTotalBadgeCompact: {
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  orderTotalTextCompact: {
    fontSize: 14,
    fontWeight: "800",
    color: "#0F172A",
  },
  orderTotalLabelCompact: {
    fontSize: 9,
    fontWeight: "600",
    color: "#94A3B8",
    marginTop: -2,
  },
  addAllButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#0F172A",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  addAllButtonText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#fff",
  },
  removeAllButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#EF4444",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  removeAllButtonText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#fff",
  },
  orderRequirementsList: {
    paddingVertical: 2,
    gap: 10,
  },
  orderReqCard: {
    width: 160,
    backgroundColor: "#F8FAFC",
    borderRadius: 12,
    padding: 10,
    borderWidth: 1.5,
    borderColor: "#E2E8F0",
  },
  orderReqCardPlanned: {
    backgroundColor: "#F0FDF4",
    borderColor: "#BBF7D0",
  },
  orderReqPaperBadge: {
    backgroundColor: "#3B82F6",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    alignSelf: "flex-start",
    marginBottom: 8,
  },
  orderReqPaperCode: {
    fontSize: 10,
    fontWeight: "800",
    color: "#fff",
  },
  orderReqContent: {
    marginBottom: 10,
  },
  orderReqRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  orderReqSpec: {
    fontSize: 12,
    fontWeight: "700",
    color: "#0F172A",
  },
  orderReqFinishBadge: {
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  orderReqFinishText: {
    fontSize: 8,
    fontWeight: "800",
    color: "#64748B",
  },
  orderReqDetail: {
    fontSize: 10,
    color: "#94A3B8",
    fontWeight: "500",
  },
  orderReqFooterPlanned: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    paddingTop: 8,
  },
  orderReqQtyInput: {
    flex: 1,
    height: 28,
    backgroundColor: "#fff",
    borderWidth: 1.5,
    borderColor: "#CBD5E1",
    borderRadius: 6,
    textAlign: "center",
    fontSize: 13,
    fontWeight: "700",
    color: "#0F172A",
    padding: 0,
  },
  orderReqRemoveBtn: {
    padding: 4,
  },
  orderReqFooterAvailable: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    paddingTop: 8,
  },
  orderReqSheets: {
    fontSize: 13,
    fontWeight: "800",
    color: "#3B82F6",
  },
  // New styles for Order Req Card with paper code prominent
  orderReqHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
  },
  orderReqPaperCodeMain: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0F172A",
  },
  orderReqCategoryBadge: {
    backgroundColor: "#3B82F6",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  orderReqCategoryText: {
    fontSize: 8,
    fontWeight: "800",
    color: "#fff",
  },
  orderReqStockRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 2,
  },
  orderReqStockLabel: {
    fontSize: 9,
    fontWeight: "600",
    color: "#94A3B8",
  },
  orderReqStockValue: {
    fontSize: 10,
    fontWeight: "700",
    color: "#0F172A",
  },
  orderDragHandle: {
    padding: 4,
    marginRight: 8,
  },
  orderCardDragging: {
    opacity: 0.9,
    transform: [{ scale: 1.02 }],
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 8,
  },
  // Completed Section Styles
  completedSection: {
    borderTopWidth: 8,
    borderTopColor: "#F1F5F9",
    backgroundColor: "#FAFBFC",
  },
  completedCountBadge: {
    backgroundColor: "#D1FAE5",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    minWidth: 32,
    alignItems: "center",
  },
  completedCountText: {
    fontSize: 14,
    fontWeight: "800",
    color: "#059669",
  },
  completedList: {
    paddingVertical: 2,
    gap: 10,
  },
  completedCard: {
    width: 180,
    backgroundColor: "#fff",
    borderRadius: 12,
    padding: 12,
    borderWidth: 1.5,
    borderColor: "#D1FAE5",
    borderLeftWidth: 4,
    borderLeftColor: "#10B981",
  },
  completedHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 8,
  },
  completedCheckBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "#D1FAE5",
    justifyContent: "center",
    alignItems: "center",
  },
  completedPiNumber: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0F172A",
    flex: 1,
  },
  completedParty: {
    fontSize: 11,
    fontWeight: "600",
    color: "#64748B",
    marginBottom: 8,
  },
  completedPaperRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 6,
  },
  completedPaperCode: {
    fontSize: 11,
    fontWeight: "700",
    color: "#3B82F6",
  },
  completedSpecs: {
    marginBottom: 10,
  },
  completedSpecText: {
    fontSize: 10,
    color: "#94A3B8",
    fontWeight: "500",
  },
  completedFooter: {
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    paddingTop: 8,
    gap: 4,
  },
  completedQtyRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  completedQtyLabel: {
    fontSize: 10,
    fontWeight: "600",
    color: "#94A3B8",
  },
  completedQtyValue: {
    fontSize: 12,
    fontWeight: "800",
    color: "#0F172A",
  },
  // Old styles (now unused but kept for reference)
  orderCardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
    marginBottom: 16,
  },
  orderHeaderInfo: {
    flex: 1,
  },
  orderNumber: {
    fontSize: 17,
    fontWeight: "800",
    color: "#0F172A",
  },
  orderParty: {
    fontSize: 12,
    color: "#64748B",
    fontWeight: "500",
    marginTop: 2,
  },
  orderTotalBadge: {
    backgroundColor: "#DBEAFE",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  orderTotalText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#1E40AF",
  },
  paperSection: {
    marginBottom: 12,
  },
  paperSectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 12,
    paddingHorizontal: 8,
  },
  paperSectionCode: {
    fontSize: 14,
    fontWeight: "800",
    color: "#0F172A",
  },
  paperSectionName: {
    fontSize: 11,
    color: "#64748B",
    fontWeight: "500",
    flex: 1,
  },
  reqChipPlanned: {
    backgroundColor: "#F0FDF4",
    borderColor: "#BBF7D0",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.6)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  confirmBox: {
    backgroundColor: "#fff",
    borderRadius: 24,
    padding: 32,
    alignItems: "center",
    maxWidth: 400,
    width: "100%",
  },
  confirmIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "#DBEAFE",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20,
  },
  confirmTitle: {
    fontSize: 20,
    fontWeight: "800",
    color: "#0F172A",
    marginBottom: 12,
    textAlign: "center",
  },
  confirmMessage: {
    fontSize: 14,
    color: "#64748B",
    textAlign: "center",
    lineHeight: 20,
    marginBottom: 24,
  },
  confirmActions: {
    flexDirection: "row",
    gap: 12,
    width: "100%",
  },
  confirmCancelBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
  },
  confirmCancelText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#64748B",
  },
  confirmConfirmBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: "#0F172A",
    alignItems: "center",
  },
  confirmConfirmText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#fff",
  },
});
