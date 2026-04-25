-- Migration: Add pi_item_id tracking, urgent flag, and approved_by
--
-- 1. pi_data.is_urgent - for multi-device urgent order sync
-- 2. pi_items.approved_by - tracks who approved extra items
-- 3. det_production_data_duplicate.pi_item_id - links logs to specific items
-- 4. Updated log_production_v2 to use pi_item_id for quota calculation
-- 5. Updated update_production_v2 to use pi_item_id for quota calculation

-- Schema changes
ALTER TABLE pi_data ADD COLUMN IF NOT EXISTS is_urgent boolean DEFAULT false;
ALTER TABLE pi_items ADD COLUMN IF NOT EXISTS approved_by text;
ALTER TABLE det_production_data_duplicate ADD COLUMN IF NOT EXISTS pi_item_id bigint;

-- Updated log_production_v2 with pi_item_id support
CREATE OR REPLACE FUNCTION log_production_v2(
  p_pi_number text,
  p_board_category text,
  p_thickness real,
  p_size text,
  p_finish text,
  p_paper1_code text,
  p_paper2_code text,
  p_grade text,
  p_total integer,
  p_press_number integer,
  p_production_date date,
  p_shift text,
  p_party_name text DEFAULT NULL,
  p_source text DEFAULT NULL,
  p_pi_item_id bigint DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_ordered_qty integer := 0;
  v_already_produced integer := 0;
  v_allocated_inc integer := 0;
  v_free_inc integer := 0;
  v_remaining_quota integer := 0;
BEGIN
  -- 1. B-grade always goes to FREE stock (no allocation against orders)
  IF p_grade = 'C' THEN
    v_free_inc := p_total;

  -- 2. FROM_STOCK transfers: Deduct from FREE, add to ALLOCATED (no new production)
  ELSIF p_source = 'FROM_STOCK' THEN
    -- Deduct from FREE stock
    UPDATE det_laminated_board_stock_duplicate
    SET quantity = quantity - p_total, last_updated = now()
    WHERE board_category = p_board_category
      AND thickness = p_thickness
      AND size = p_size
      AND grade = p_grade
      AND finish = p_finish
      AND paper1_code = p_paper1_code
      AND paper2_code = p_paper2_code
      AND status = 'FREE';

    -- Add to ALLOCATED stock
    INSERT INTO det_laminated_board_stock_duplicate (
      board_category, thickness, size, grade, finish, paper1_code, paper2_code, quantity, status
    ) VALUES (
      p_board_category, p_thickness, p_size, p_grade, p_finish, p_paper1_code, p_paper2_code, p_total, 'ALLOCATED'
    ) ON CONFLICT (board_category, thickness, size, grade, finish, paper1_code, paper2_code, status)
    DO UPDATE SET quantity = det_laminated_board_stock_duplicate.quantity + EXCLUDED.quantity, last_updated = now();

    -- Insert production log with FROM_STOCK source
    INSERT INTO det_production_data_duplicate (
      pi_number, board_category, thickness, size, finish,
      paper1_code, paper2_code, grade, total, press_number,
      production_date, shift, party_name, source, pi_item_id, created_at
    ) VALUES (
      p_pi_number, p_board_category, p_thickness, p_size, p_finish,
      p_paper1_code, p_paper2_code, p_grade, p_total, p_press_number,
      p_production_date, p_shift, p_party_name, 'FROM_STOCK', p_pi_item_id, now()
    );

    -- Skip the rest of the function for FROM_STOCK
    RETURN;

  -- 3. Determine Quota split for REAL orders (not STOCK-* and not B-grade)
  ELSIF p_pi_number NOT LIKE 'STOCK-%' THEN
    -- Use pi_item_id for precise matching when available, else fall back to field matching
    IF p_pi_item_id IS NOT NULL THEN
      SELECT COALESCE(quantity, 0) INTO v_ordered_qty
      FROM pi_items WHERE id = p_pi_item_id;

      SELECT COALESCE(SUM(total), 0) INTO v_already_produced
      FROM det_production_data_duplicate
      WHERE pi_item_id = p_pi_item_id AND grade = p_grade;
    ELSE
      -- Fallback: field-based matching (for old data)
      SELECT COALESCE(SUM(quantity), 0) INTO v_ordered_qty
      FROM pi_items
      WHERE pi_number = p_pi_number
        AND board_category = p_board_category
        AND thickness::real = p_thickness
        AND size = p_size
        AND finish = p_finish
        AND paper1_code = p_paper1_code
        AND paper2_code = p_paper2_code
        AND grade = p_grade;

      SELECT COALESCE(SUM(total), 0) INTO v_already_produced
      FROM det_production_data_duplicate
      WHERE pi_number = p_pi_number
        AND board_category = p_board_category
        AND thickness::real = p_thickness
        AND size = p_size
        AND finish = p_finish
        AND paper1_code = p_paper1_code
        AND paper2_code = p_paper2_code
        AND grade = p_grade;
    END IF;

    v_remaining_quota := v_ordered_qty - v_already_produced;

    IF v_remaining_quota > 0 THEN
      v_allocated_inc := LEAST(p_total, v_remaining_quota);
      v_free_inc := GREATEST(0, p_total - v_remaining_quota);
    ELSE
      v_free_inc := p_total;
    END IF;
  ELSE
    -- STOCK-* orders: everything goes to FREE
    v_free_inc := p_total;
  END IF;

  -- 4. Insert into production logs
  INSERT INTO det_production_data_duplicate (
    pi_number, board_category, thickness, size, finish,
    paper1_code, paper2_code, grade, total, press_number,
    production_date, shift, party_name, source, pi_item_id, created_at
  ) VALUES (
    p_pi_number, p_board_category, p_thickness, p_size, p_finish,
    p_paper1_code, p_paper2_code, p_grade, p_total, p_press_number,
    p_production_date, p_shift, p_party_name, p_source, p_pi_item_id, now()
  );

  -- 5. Board Stock Upserts
  IF v_allocated_inc > 0 THEN
    INSERT INTO det_laminated_board_stock_duplicate (
      board_category, thickness, size, grade, finish, paper1_code, paper2_code, quantity, status
    ) VALUES (
      p_board_category, p_thickness, p_size, p_grade, p_finish, p_paper1_code, p_paper2_code, v_allocated_inc, 'ALLOCATED'
    ) ON CONFLICT (board_category, thickness, size, grade, finish, paper1_code, paper2_code, status)
    DO UPDATE SET quantity = det_laminated_board_stock_duplicate.quantity + EXCLUDED.quantity, last_updated = now();
  END IF;

  IF v_free_inc > 0 THEN
    INSERT INTO det_laminated_board_stock_duplicate (
      board_category, thickness, size, grade, finish, paper1_code, paper2_code, quantity, status
    ) VALUES (
      p_board_category, p_thickness, p_size, p_grade, p_finish, p_paper1_code, p_paper2_code, v_free_inc, 'FREE'
    ) ON CONFLICT (board_category, thickness, size, grade, finish, paper1_code, paper2_code, status)
    DO UPDATE SET quantity = det_laminated_board_stock_duplicate.quantity + EXCLUDED.quantity, last_updated = now();
  END IF;

  -- 6. Paper Stock Deduction (skip for FROM_STOCK - already handled above with RETURN)
  IF p_paper1_code = p_paper2_code THEN
    UPDATE det_paper_stock_duplicate
    SET ac_room_stock = ac_room_stock - (2 * p_total)
    WHERE paper_code = p_paper1_code;
  ELSE
    IF p_paper1_code IS NOT NULL AND p_paper1_code <> '-' THEN
      UPDATE det_paper_stock_duplicate
      SET ac_room_stock = ac_room_stock - p_total
      WHERE paper_code = p_paper1_code;
    END IF;
    IF p_paper2_code IS NOT NULL AND p_paper2_code <> '-' THEN
      UPDATE det_paper_stock_duplicate
      SET ac_room_stock = ac_room_stock - p_total
      WHERE paper_code = p_paper2_code;
    END IF;
  END IF;
END;
$$;

-- Updated update_production_v2 with pi_item_id support for quota calculation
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
      IF v_qty_diff > 0 THEN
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
      IF v_old_record.pi_number NOT LIKE 'STOCK-%' THEN
        -- Use pi_item_id for precise matching when available
        IF v_old_record.pi_item_id IS NOT NULL THEN
          SELECT COALESCE(quantity, 0) INTO v_ordered_qty
          FROM pi_items WHERE id = v_old_record.pi_item_id;

          SELECT COALESCE(SUM(total), 0) INTO v_already_produced
          FROM det_production_data_duplicate
          WHERE pi_item_id = v_old_record.pi_item_id
            AND grade = v_old_record.grade
            AND id <> p_id;
        ELSE
          -- Fallback: field-based matching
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
            AND id <> p_id;
        END IF;

        v_remaining_quota := v_ordered_qty - v_already_produced;

        IF v_qty_diff > 0 THEN
          IF v_remaining_quota > 0 THEN
            v_allocated_change := LEAST(v_qty_diff, v_remaining_quota);
            v_free_change := v_qty_diff - v_allocated_change;
          ELSE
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
