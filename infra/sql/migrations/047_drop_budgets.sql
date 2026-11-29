-- Budgets were removed from the product (commit 2c20cd3). Drop their tables.
-- Older back-ups that still contain budget data restore without them.
drop table if exists hidden_budget_items;
drop table if exists annual_budgets;
drop table if exists budgets;

-- Report signals for budgets no longer exist.
delete from report_signal_statuses
 where signal_id like 'budget%'
    or signal_id like 'unplanned%';
