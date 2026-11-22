-- Supplement to the team's migration. Original team SQL is kept unchanged.
ALTER TYPE issue_priority_type ADD VALUE IF NOT EXISTS 'medium' BEFORE 'urgent';
ALTER TABLE dorm_document_requirements ADD COLUMN document_name VARCHAR(150),ADD COLUMN accepted_file_types TEXT[];
ALTER TABLE dorm_document_requirements DISABLE TRIGGER USER;
UPDATE dorm_document_requirements q SET document_name=t.document_name,accepted_file_types=t.accepted_file_types FROM document_types t WHERE t.document_type_id=q.document_type_id;
ALTER TABLE dorm_document_requirements ENABLE TRIGGER USER;
ALTER TABLE dorm_document_requirements ALTER COLUMN document_name SET NOT NULL,ALTER COLUMN accepted_file_types SET NOT NULL;
ALTER TABLE dorm_document_requirements DROP COLUMN document_type_id;
ALTER TABLE dorm_document_requirements ADD UNIQUE(dorm_id,document_name);
DROP TABLE document_types;
-- Preserve each existing bill's exact penalty history in the existing audit trail.
INSERT INTO audit_logs(dorm_id,actor_type,admin_id,action,target_table,target_id,new_data,reason)
SELECT s.dorm_id,CASE WHEN p.created_by_admin_id IS NULL THEN 'system'::audit_actor_type ELSE 'admin'::audit_actor_type END,p.created_by_admin_id,'billing.penalty_snapshot','bills',p.bill_id,to_jsonb(p),'Preserved during schema v3 migration'
FROM bill_penalty_policies p JOIN bills b USING(bill_id) JOIN tenancies s USING(tenancy_id) ORDER BY p.effective_from,p.bill_penalty_policy_id;
INSERT INTO audit_logs(dorm_id,actor_type,admin_id,action,target_table,target_id,old_data,reason)
SELECT dorm_id,CASE WHEN created_by_admin_id IS NULL THEN 'system'::audit_actor_type ELSE 'admin'::audit_actor_type END,created_by_admin_id,'schema.v3.penalty_legacy','dorm_penalty_policies',penalty_policy_id,to_jsonb(p),'Historical policy before removal of grace-period column' FROM dorm_penalty_policies p;
DROP TABLE bill_penalty_policies;
ALTER TABLE dorm_penalty_policies DROP COLUMN grace_period_days;
ALTER TABLE bill_items DROP COLUMN amount;
ALTER TABLE room_equipment DROP COLUMN condition,DROP COLUMN damage_description,DROP COLUMN checked_by_admin_id,DROP COLUMN checked_at;
DROP TYPE equipment_condition_type;
-- Existing staff and permissions remain associated with the same dorm and membership.
INSERT INTO staff_registrations(dorm_id,membership_id,admin_id,status,reviewed_by_admin_id,reviewed_at,created_at)
SELECT m.dorm_id,m.membership_id,m.admin_id,'approved',d.owner_admin_id,GREATEST(now(),m.created_at),m.created_at
FROM dorm_memberships m JOIN dorms d USING(dorm_id);
