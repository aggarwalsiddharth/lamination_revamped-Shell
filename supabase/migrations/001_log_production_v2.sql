-- Updated log_production_v2 function
-- Changes:
-- 1. Added B-grade check - B-grade ("C") always goes to FREE stock
-- 2. Added grade filter when calculating ordered quantity from pi_items
-- 3. Added p_source parameter to skip paper deduction for FROM_STOCK transfers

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
  p_source text DEFAULT NULL  -- NEW: 'FROM_STOCK' to skip paper deduction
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
      production_date, shift, party_name, source, created_at
    ) VALUES (
      p_pi_number, p_board_category, p_thickness, p_size, p_finish,
      p_paper1_code, p_paper2_code, p_grade, p_total, p_press_number,
      p_production_date, p_shift, p_party_name, 'FROM_STOCK', now()
    );

    -- Skip the rest of the function for FROM_STOCK
    RETURN;

  -- 3. Determine Quota split for REAL orders (not STOCK-* and not B-grade)
  ELSIF p_pi_number NOT LIKE 'STOCK-%' THEN
    -- Get ordered quantity (now filtered by grade)
    SELECT COALESCE(SUM(quantity), 0) INTO v_ordered_qty
    FROM pi_items
    WHERE pi_number = p_pi_number
      AND board_category = p_board_category
      AND thickness::real = p_thickness
      AND size = p_size
      AND finish = p_finish
      AND paper1_code = p_paper1_code
      AND paper2_code = p_paper2_code
      AND grade = p_grade;  -- Added grade filter

    -- Get already produced quantity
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
    production_date, shift, party_name, source, created_at
  ) VALUES (
    p_pi_number, p_board_category, p_thickness, p_size, p_finish,
    p_paper1_code, p_paper2_code, p_grade, p_total, p_press_number,
    p_production_date, p_shift, p_party_name, p_source, now()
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
    -- BSL Case: Deduct 2x sheets from single paper
    UPDATE det_paper_stock_duplicate
    SET ac_room_stock = ac_room_stock - (2 * p_total)
    WHERE paper_code = p_paper1_code;
  ELSE
    -- Mixed Case: Deduct 1x from each paper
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
