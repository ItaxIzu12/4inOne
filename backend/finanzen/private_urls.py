from django.urls import path
from rest_framework.routers import SimpleRouter
from .private_api import PrivateTransactionViewSet, PrivateCategoryViewSet, MonthlyBudgetViewSet, SavingsGoalViewSet, PrivateRangeSummaryView, PrivateSummaryView, PrivateYearSummaryView, SetupCategoriesView
from .private_contracts import ContractListView, ContractPaymentView
from .private_budgets import PeriodBudgetViewSet
from .private_rules import PaymentRuleViewSet
router = SimpleRouter()
router.register('transactions', PrivateTransactionViewSet, basename='private-transaction')
router.register('categories', PrivateCategoryViewSet, basename='private-category')
router.register('budgets', MonthlyBudgetViewSet, basename='private-budget')
router.register('goals', SavingsGoalViewSet, basename='savings-goal')
router.register('rules', PaymentRuleViewSet, basename='payment-rule')
router.register('period-budgets', PeriodBudgetViewSet, basename='period-budget')
urlpatterns = [path('contracts/', ContractListView.as_view()), path('contracts/<int:contract_id>/zahlung/', ContractPaymentView.as_view()), path('summary/',PrivateSummaryView.as_view()), path('summary/year/',PrivateYearSummaryView.as_view()), path('summary/range/', PrivateRangeSummaryView.as_view()), path('categories/setup/',SetupCategoriesView.as_view()), *router.urls]
