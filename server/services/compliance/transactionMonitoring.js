export const assessWithdrawalVelocity = (rows = []) => {
  const flags = [];
  for (const row of rows) {
    const count = Number(row.withdrawal_count || 0);
    if (count >= 10) {
      flags.push({ asset: row.coin, count, riskLevel: 'HIGH', reasonCode: 'HIGH_FREQUENCY_WITHDRAWALS' });
    } else if (count >= 5) {
      flags.push({ asset: row.coin, count, riskLevel: 'MEDIUM', reasonCode: 'RAPID_WITHDRAWALS' });
    }
  }
  return flags;
};

export const runInternalTransactionMonitoring = async (pool, userId) => {
  const { rows } = await pool.query(
    `SELECT coin,
            COUNT(*)::int AS withdrawal_count,
            MAX(amount)::numeric(30,8)::text AS largest_withdrawal
     FROM transactions
     WHERE user_id = $1
       AND type = 'WITHDRAWAL'
       AND status IN ('PENDING', 'COMPLETED')
       AND created_at >= NOW() - INTERVAL '24 hours'
     GROUP BY coin
     ORDER BY coin`,
    [userId]
  );

  const flags = assessWithdrawalVelocity(rows);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const cases = [];
    for (const flag of flags) {
      const source = rows.find((row) => row.coin === flag.asset);
      const { rows: [existing] } = await client.query(
        `SELECT id FROM aml_cases
         WHERE user_id = $1
           AND status IN ('OPEN', 'UNDER_REVIEW')
           AND details->>'asset' = $2
           AND reason_codes @> ARRAY[$3]::text[]
           AND created_at >= NOW() - INTERVAL '24 hours'
         ORDER BY created_at DESC LIMIT 1
         FOR UPDATE`,
        [userId, flag.asset, flag.reasonCode]
      );

      if (existing) {
        const { rows: [caseRow] } = await client.query(
          `UPDATE aml_cases
           SET risk_level = CASE WHEN $1 = 'HIGH' THEN 'HIGH' ELSE risk_level END,
               updated_at = NOW()
           WHERE id = $2
           RETURNING id, risk_level, reason_codes, status, created_at`,
          [flag.riskLevel, existing.id]
        );
        cases.push(caseRow);
        continue;
      }

      const { rows: [caseRow] } = await client.query(
        `INSERT INTO aml_cases (user_id, risk_level, reason_codes, details)
         VALUES ($1, $2, $3, $4::jsonb)
         RETURNING id, risk_level, reason_codes, status, created_at`,
        [
          userId,
          flag.riskLevel,
          [flag.reasonCode],
          JSON.stringify({
            source: 'INTERNAL_RULES_ONLY',
            asset: flag.asset,
            withdrawal_count_24h: flag.count,
            largest_withdrawal: source?.largest_withdrawal || null,
            auto_action_taken: false
          })
        ]
      );
      cases.push(caseRow);
    }

    await client.query(
      `INSERT INTO kyc_verification_logs (user_id, action, result, score, details)
       VALUES ($1, 'internal_transaction_monitoring', $2, $3, $4::jsonb)`,
      [
        userId,
        flags.length ? 'flagged' : 'cleared',
        flags.reduce((highest, flag) => Math.max(highest, flag.riskLevel === 'HIGH' ? 80 : 50), 0),
        JSON.stringify({
          source: 'INTERNAL_RULES_ONLY',
          window_hours: 24,
          assets_checked: rows.map((row) => row.coin),
          case_ids: cases.map((item) => item.id),
          sanctions_screening: 'NOT_PERFORMED',
          account_action: 'NONE'
        })
      ]
    );
    await client.query('COMMIT');
    return {
      source: 'INTERNAL_RULES_ONLY',
      status: flags.length ? 'FLAGGED_FOR_REVIEW' : 'NO_INTERNAL_RULE_MATCH',
      cases,
      sanctionsScreening: 'NOT_PERFORMED',
      automaticAccountAction: false
    };
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  } finally {
    client.release();
  }
};
