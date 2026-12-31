-- void:allow-destructive
-- soko からの引き継ぎリンクを消す。全員がパスキーを作り直し、リンクはすべて使用済み（2026-12-31 に本番で確認）
DROP TABLE `account_claims`;
