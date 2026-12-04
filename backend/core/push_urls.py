from django.urls import path

from core.push_views import (
    PushOverviewView,
    PushPreferencesView,
    PushSubscriptionDetailView,
    PushSubscriptionsView,
    PushTestView,
    PushUnsubscribeView,
)

urlpatterns = [
    path('', PushOverviewView.as_view(), name='push'),
    path('preferences/', PushPreferencesView.as_view(), name='push-preferences'),
    path('subscriptions/', PushSubscriptionsView.as_view(), name='push-subscriptions'),
    path('subscriptions/<int:pk>/', PushSubscriptionDetailView.as_view(), name='push-subscription-detail'),
    path('unsubscribe/', PushUnsubscribeView.as_view(), name='push-unsubscribe'),
    path('test/', PushTestView.as_view(), name='push-test'),
]
