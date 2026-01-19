-- New update_production_v2 function
-- Handles editing production entries with proper stock and paper adjustments
--
-- Logic:
-- 1. Fetch old record details
-- 2. Calculate quantity difference (new - old)
-- 3. If quantity changed:
--    a. Adjust board stock (add/remove based on difference)
--    b. Adjust paper stock (add/remove based on difference)
-- 4. Update the production record

CREATE OR REPLACE FUNCTION update_production_v2(
  p_id integer,
  p_press_number integer,
  p_total integer
)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_old_record RECORD;
  v_qty_diff integer;
  v_ordered_qty integer := 0;
  v_already_produced integer := 0;
  v_remaining_quota integer := 0;
  v_allocated_change integer := 0;
  v_free_change integer := 0;
  v_current_allocated integer := 0;
BEGIN
  -- 1. Fetch old record details
  SELECT * INTO v_old_record
  FROM det_production_data_duplicate
  WHERE id = p_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Production record with id % not found', p_id;
  END IF;

  -- Calculate quantity difference
  v_qty_diff := p_total - v_old_record.total;

  -- 2. If quantity changed, adjust stocks
  IF v_qty_diff <> 0 THEN

    -- Handle FROM_STOCK entries differently
    IF v_old_record.source = 'FROM_STOCK' THEN
      -- FROM_STOCK entries only affect ALLOCATED stock (no paper changes)
      IF v_qty_diff > 0 THEN
        -- Increasing: Deduct more from FREE, add more to ALLOCATED
        UPDATE det_laminated_board_stock_duplicate
        SET quantity = quantity - v_qty_diff, last_updated = now()
        WHERE board_category = v_old_record.board_category
          AND thickness = v_old_record.thickness::real
          AND size = v_old_record.size
          AND grade = v_old_record.grade
          AND finish = v_old_record.finish
          AND paper1_code = v_old_record.paper1_code
          AND paper2_code = v_old_record.paper2_code
          AND status = 'FREE';

        UPDATE det_laminated_board_stock_duplicate
        SET quantity = quantity + v_qty_diff, last_updated = now()
        WHERE board_category = v_old_record.board_category
          AND thickness = v_old_record.thickness::real
          AND size = v_old_record.size
          AND grade = v_old_record.grade
          AND finish = v_old_record.finish
          AND paper1_code = v_old_record.paper1_code
          AND paper2_code = v_old_record.paper2_code
          AND status = 'ALLOCATED';
      ELSE
        -- Decreasing: Return to FREE, remove from ALLOCATED
        UPDATE det_laminated_board_stock_duplicate
        SET quantity = quantity + ABS(v_qty_diff), last_updated = now()
        WHERE board_category = v_old_record.board_category
          AND thickness = v_old_record.thickness::real
          AND size = v_old_record.size
          AND grade = v_old_record.grade
          AND finish = v_old_record.finish
          AND paper1_code = v_old_record.paper1_code
          AND paper2_code = v_old_record.paper2_code
          AND status = 'FREE';

        UPDATE det_laminated_board_stock_duplicate
        SET quantity = quantity - ABS(v_qty_diff), last_updated = now()
        WHERE board_category = v_old_record.board_category
          AND thickness = v_old_record.thickness::real
          AND size = v_old_record.size
          AND grade = v_old_record.grade
          AND finish = v_old_record.finish
          AND paper1_code = v_old_record.paper1_code
          AND paper2_code = v_old_record.paper2_code
          AND status = 'ALLOCATED';
      END IF;

    -- Handle B-grade entries (only FREE stock, with paper changes)
    ELSIF v_old_record.grade = 'C' THEN
      -- B-grade only affects FREE stock
      UPDATE det_laminated_board_stock_duplicate
      SET quantity = quantity + v_qty_diff, last_updated = now()
      WHERE board_category = v_old_record.board_category
        AND thickness = v_old_record.thickness::real
        AND size = v_old_record.size
        AND grade = v_old_record.grade
        AND finish = v_old_record.finish
        AND paper1_code = v_old_record.paper1_code
        AND paper2_code = v_old_record.paper2_code
        AND status = 'FREE';

      -- Adjust paper stock for B-grade
      IF v_old_record.paper1_code = v_old_record.paper2_code THEN
        UPDATE det_paper_stock_duplicate
        SET ac_room_stock = ac_room_stock - (2 * v_qty_diff)
        WHERE paper_code = v_old_record.paper1_code;
      ELSE
        IF v_old_record.paper1_code IS NOT NULL AND v_old_record.paper1_code <> '-' THEN
          UPDATE det_paper_stock_duplicate
          SET ac_room_stock = ac_room_stock - v_qty_diff
          WHERE paper_code = v_old_record.paper1_code;
        END IF;
        IF v_old_record.paper2_code IS NOT NULL AND v_old_record.paper2_code <> '-' THEN
          UPDATE det_paper_stock_duplicate
          SET ac_room_stock = ac_room_stock - v_qty_diff
          WHERE paper_code = v_old_record.paper2_code;
        END IF;
      END IF;

    -- Handle regular production entries
    ELSE
      -- For regular entries, we need to recalculate quota allocation

      IF v_old_record.pi_number NOT LIKE 'STOCK-%' THEN
        -- Get ordered quantity (filtered by grade)
        SELECT COALESCE(SUM(quantity), 0) INTO v_ordered_qty
        FROM pi_items
        WHERE pi_number = v_old_record.pi_number
          AND board_category = v_old_record.board_category
          AND thickness::real = v_old_record.thickness::real
          AND size = v_old_record.size
          AND finish = v_old_record.finish
          AND paper1_code = v_old_record.paper1_code
          AND paper2_code = v_old_record.paper2_code
          AND grade = v_old_record.grade;

        -- Get already produced (excluding current record)
        SELECT COALESCE(SUM(total), 0) INTO v_already_produced
        FROM det_production_data_duplicate
        WHERE pi_number = v_old_record.pi_number
          AND board_category = v_old_record.board_category
          AND thickness::real = v_old_record.thickness::real
          AND size = v_old_record.size
          AND finish = v_old_record.finish
          AND paper1_code = v_old_record.paper1_code
          AND paper2_code = v_old_record.paper2_code
          AND grade = v_old_record.grade
          AND id <> p_id;  -- Exclude current record

        v_remaining_quota := v_ordered_qty - v_already_produced;

        -- Calculate how much should be in ALLOCATED vs FREE for NEW total
        IF v_remaining_quota > 0 THEN
          v_allocated_change := LEAST(p_total, v_remaining_quota);
          v_free_change := GREATEST(0, p_total - v_remaining_quota);
        ELSE
          v_free_change := p_total;
        END IF;

        -- Get current ALLOCATED for this spec (to calculate what old record contributed)
        SELECT COALESCE(quantity, 0) INTO v_current_allocated
        FROM det_laminated_board_stock_duplicate
        WHERE board_category = v_old_record.board_category
          AND thickness = v_old_record.thickness::real
          AND size = v_old_record.size
          AND grade = v_old_record.grade
          AND finish = v_old_record.finish
          AND paper1_code = v_old_record.paper1_code
          AND paper2_code = v_old_record.paper2_code
          AND status = 'ALLOCATED';

        -- Calculate what the old record contributed to ALLOCATED
        -- old_allocated_contribution = LEAST(old_total, ordered_qty - (already_produced - old_total))
        -- Simplified: we just apply the difference proportionally

        -- Remove old contribution and add new contribution
        -- For simplicity: adjust both ALLOCATED and FREE based on the difference
        IF v_qty_diff > 0 THEN
          -- Increasing production
          IF v_remaining_quota > 0 THEN
            -- Some can go to ALLOCATED
            v_allocated_change := LEAST(v_qty_diff, v_remaining_quota);
            v_free_change := v_qty_diff - v_allocated_change;
          ELSE
            -- All goes to FREE
            v_free_change := v_qty_diff;
            v_allocated_change := 0;
          END IF;

          IF v_allocated_change > 0 THEN
            INSERT INTO det_laminated_board_stock_duplicate (
              board_category, thickness, size, grade, finish, paper1_code, paper2_code, quantity, status
            ) VALUES (
              v_old_record.board_category, v_old_record.thickness::real, v_old_record.size,
              v_old_record.grade, v_old_record.finish, v_old_record.paper1_code,
              v_old_record.paper2_code, v_allocated_change, 'ALLOCATED'
            ) ON CONFLICT (board_category, thickness, size, grade, finish, paper1_code, paper2_code, status)
            DO UPDATE SET quantity = det_laminated_board_stock_duplicate.quantity + EXCLUDED.quantity, last_updated = now();
          END IF;

          IF v_free_change > 0 THEN
            INSERT INTO det_laminated_board_stock_duplicate (
              board_category, thickness, size, grade, finish, paper1_code, paper2_code, quantity, status
            ) VALUES (
              v_old_record.board_category, v_old_record.thickness::real, v_old_record.size,
              v_old_record.grade, v_old_record.finish, v_old_record.paper1_code,
              v_old_record.paper2_code, v_free_change, 'FREE'
            ) ON CONFLICT (board_category, thickness, size, grade, finish, paper1_code, paper2_code, status)
            DO UPDATE SET quantity = det_laminated_board_stock_duplicate.quantity + EXCLUDED.quantity, last_updated = now();
          END IF;

        ELSE
          -- Decreasing production (v_qty_diff is negative)
          -- Remove from FREE first, then ALLOCATED
          DECLARE
            v_to_remove integer := ABS(v_qty_diff);
            v_free_qty integer := 0;
          BEGIN
            SELECT COALESCE(quantity, 0) INTO v_free_qty
            FROM det_laminated_board_stock_duplicate
            WHERE board_category = v_old_record.board_category
              AND thickness = v_old_record.thickness::real
              AND size = v_old_record.size
              AND grade = v_old_record.grade
              AND finish = v_old_record.finish
              AND paper1_code = v_old_record.paper1_code
              AND paper2_code = v_old_record.paper2_code
              AND status = 'FREE';

            IF v_free_qty >= v_to_remove THEN
              -- All from FREE
              UPDATE det_laminated_board_stock_duplicate
              SET quantity = quantity - v_to_remove, last_updated = now()
              WHERE board_category = v_old_record.board_category
                AND thickness = v_old_record.thickness::real
                AND size = v_old_record.size
                AND grade = v_old_record.grade
                AND finish = v_old_record.finish
                AND paper1_code = v_old_record.paper1_code
                AND paper2_code = v_old_record.paper2_code
                AND status = 'FREE';
            ELSE
              -- Take what we can from FREE, rest from ALLOCATED
              UPDATE det_laminated_board_stock_duplicate
              SET quantity = 0, last_updated = now()
              WHERE board_category = v_old_record.board_category
                AND thickness = v_old_record.thickness::real
                AND size = v_old_record.size
                AND grade = v_old_record.grade
                AND finish = v_old_record.finish
                AND paper1_code = v_old_record.paper1_code
                AND paper2_code = v_old_record.paper2_code
                AND status = 'FREE';

              UPDATE det_laminated_board_stock_duplicate
              SET quantity = quantity - (v_to_remove - v_free_qty), last_updated = now()
              WHERE board_category = v_old_record.board_category
                AND thickness = v_old_record.thickness::real
                AND size = v_old_record.size
                AND grade = v_old_record.grade
                AND finish = v_old_record.finish
                AND paper1_code = v_old_record.paper1_code
                AND paper2_code = v_old_record.paper2_code
                AND status = 'ALLOCATED';
            END IF;
          END;
        END IF;

      ELSE
        -- STOCK-* orders: everything is FREE
        UPDATE det_laminated_board_stock_duplicate
        SET quantity = quantity + v_qty_diff, last_updated = now()
        WHERE board_category = v_old_record.board_category
          AND thickness = v_old_record.thickness::real
          AND size = v_old_record.size
          AND grade = v_old_record.grade
          AND finish = v_old_record.finish
          AND paper1_code = v_old_record.paper1_code
          AND paper2_code = v_old_record.paper2_code
          AND status = 'FREE';
      END IF;

      -- Adjust paper stock for regular entries (not FROM_STOCK)
      IF v_old_record.paper1_code = v_old_record.paper2_code THEN
        UPDATE det_paper_stock_duplicate
        SET ac_room_stock = ac_room_stock - (2 * v_qty_diff)
        WHERE paper_code = v_old_record.paper1_code;
      ELSE
        IF v_old_record.paper1_code IS NOT NULL AND v_old_record.paper1_code <> '-' THEN
          UPDATE det_paper_stock_duplicate
          SET ac_room_stock = ac_room_stock - v_qty_diff
          WHERE paper_code = v_old_record.paper1_code;
        END IF;
        IF v_old_record.paper2_code IS NOT NULL AND v_old_record.paper2_code <> '-' THEN
          UPDATE det_paper_stock_duplicate
          SET ac_room_stock = ac_room_stock - v_qty_diff
          WHERE paper_code = v_old_record.paper2_code;
        END IF;
      END IF;

    END IF;
  END IF;

  -- 3. Update the production record
  UPDATE det_production_data_duplicate
  SET press_number = p_press_number,
      total = p_total
  WHERE id = p_id;

END;
$$;
