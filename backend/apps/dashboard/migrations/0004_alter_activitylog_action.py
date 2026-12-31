from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("dashboard", "0003_alter_activitylog_action"),
    ]

    operations = [
        migrations.AlterField(
            model_name="activitylog",
            name="action",
            field=models.CharField(
                choices=[
                    ("LOGIN", "Login"),
                    ("LOGOUT", "Logout"),
                    ("CHANGE_PASSWORD", "Change password"),
                    ("RESET_PASSWORD", "Reset password"),
                    ("CREATE_EMPLOYEE", "Create employee"),
                    ("UPDATE_EMPLOYEE", "Update employee"),
                    ("DELETE_EMPLOYEE", "Delete employee"),
                    ("CREATE_DIRECTORATE", "Create directorate"),
                    ("UPDATE_DIRECTORATE", "Update directorate"),
                    ("DELETE_DIRECTORATE", "Delete directorate"),
                    ("ACTIVATE_DIRECTORATE", "Activate directorate"),
                    ("DEACTIVATE_DIRECTORATE", "Deactivate directorate"),
                    ("CREATE_DEPARTMENT", "Create department"),
                    ("UPDATE_DEPARTMENT", "Update department"),
                    ("DELETE_DEPARTMENT", "Delete department"),
                    ("CREATE_BRANCH", "Create branch"),
                    ("UPDATE_BRANCH", "Update branch"),
                    ("DELETE_BRANCH", "Delete branch"),
                    ("CREATE_SUB_BRANCH", "Create sub branch"),
                    ("UPDATE_SUB_BRANCH", "Update sub branch"),
                    ("DELETE_SUB_BRANCH", "Delete sub branch"),
                    ("CREATE_USER", "Create user"),
                    ("UPDATE_USER", "Update user"),
                    ("DELETE_USER", "Delete user"),
                    ("UPDATE_PROFILE", "Update profile"),
                    ("CREATE_ASSIGNMENT", "Create employee assignment"),
                    ("IMPORT_ORG_STRUCTURE", "Import organization structure"),
                    ("CREATE_VISIT", "Create visit"),
                    ("UPDATE_VISIT", "Update visit"),
                    ("DELETE_VISIT", "Delete visit"),
                    ("CREATE_AGENCY", "Create agency"),
                    ("UPDATE_AGENCY", "Update agency"),
                    ("DELETE_AGENCY", "Delete agency"),
                ],
                max_length=30,
            ),
        ),
    ]
